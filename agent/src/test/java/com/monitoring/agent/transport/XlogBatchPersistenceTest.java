package com.monitoring.agent.transport;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.monitoring.agent.collection.SnapshotPersistence;
import com.monitoring.agent.security.TokenCipher;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.sql.BatchUpdateException;
import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.PreparedStatement;
import java.util.Base64;

import javax.sql.DataSource;

class XlogBatchPersistenceTest {
    private static final ObjectMapper JSON = new ObjectMapper();

    @ParameterizedTest
    @ValueSource(ints = {1, 50})
    void savesTheEntireBatchWithOneCommit(int count) throws Exception {
        try (var fixture = new Fixture()) {
            when(fixture.statement.executeBatch()).thenReturn(new int[count]);

            fixture.hub.storeXlogs("sample/prod", items(count));

            verify(fixture.statement, times(count)).addBatch();
            verify(fixture.statement).executeBatch();
            verify(fixture.statement, never()).executeUpdate();
            verify(fixture.connection).commit();
            verify(fixture.connection, never()).rollback();
            verify(fixture.statement, times(count)).setString(1, "sample");
            verify(fixture.statement, times(count)).setString(2, "prod");
            verify(fixture.statement, times(count)).setString(6, "GET");
            verify(fixture.statement, times(count)).setString(7, "/test");
            verify(fixture.statement, never()).setString(anyInt(), eq("must-not-be-stored"));
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"203.0.113.7", "2001:db8::7", "::ffff:203.0.113.7", "fe80::1%eth0"})
    void storesOptionalClientIpWithoutOtherExtraFields(String clientIp) throws Exception {
        try (var fixture = new Fixture()) {
            var items = items(1);
            ((tools.jackson.databind.node.ObjectNode) items.get(0)).put("client_ip", clientIp);
            when(fixture.statement.executeBatch()).thenReturn(new int[] {1});

            fixture.hub.storeXlogs("sample/prod", items);

            verify(fixture.statement).setString(8, clientIp);
            verify(fixture.statement, never()).setString(anyInt(), eq("must-not-be-stored"));
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"\"not-an-ip\"", "\"203.0.113.7, 10.0.0.1\"", "123", "null", "\"\""})
    void rejectsInvalidClientIpBeforeOpeningATransaction(String value) throws Exception {
        try (var fixture = new Fixture()) {
            var items = items(1);
            ((tools.jackson.databind.node.ObjectNode) items.get(0))
                    .set("client_ip", JSON.readTree(value));

            assertThrows(
                    IllegalArgumentException.class,
                    () -> fixture.hub.storeXlogs("sample/prod", items));

            verifyNoInteractions(fixture.source);
        }
    }

    @Test
    void rollsBackInsteadOfCommittingWhenTheDriverPartiallyExecutesABatch() throws Exception {
        try (var fixture = new Fixture()) {
            when(fixture.statement.executeBatch())
                    .thenThrow(new BatchUpdateException("batch failed", "23514", new int[] {1}));

            assertThrows(
                    DataAccessException.class,
                    () -> fixture.hub.storeXlogs("sample/prod", items(2)));

            verify(fixture.connection).rollback();
            verify(fixture.connection, never()).commit();
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"path", "method", "status", "duration_ms", "started_at"})
    void validatesEvenTheLastItemBeforeOpeningATransaction(String field) throws Exception {
        try (var fixture = new Fixture()) {
            var items = items(2);
            ((tools.jackson.databind.node.ObjectNode) items.get(1)).put(field, "invalid");

            assertThrows(
                    IllegalArgumentException.class,
                    () -> fixture.hub.storeXlogs("sample/prod", items));

            verifyNoInteractions(fixture.source);
        }
    }

    @Test
    void skipsEmptyBatchesAndRejectsOversizedOrNonArrayBatches() throws Exception {
        try (var fixture = new Fixture()) {
            fixture.hub.storeXlogs("sample/prod", items(0));
            assertThrows(
                    IllegalArgumentException.class,
                    () -> fixture.hub.storeXlogs("sample/prod", items(51)));
            assertThrows(
                    IllegalArgumentException.class,
                    () -> fixture.hub.storeXlogs("sample/prod", JSON.createObjectNode()));

            verifyNoInteractions(fixture.source);
        }
    }

    private static JsonNode items(int count) {
        var items = JSON.createArrayNode();
        for (int index = 0; index < count; index++) {
            items.add(
                    JSON.createObjectNode()
                            .put("started_at", 1_800_000_000_000L + index)
                            .put("path", "/test")
                            .put("method", "GET")
                            .put("status", 200)
                            .put("duration_ms", 12)
                            .put("secret", "must-not-be-stored"));
        }
        return items;
    }

    private static final class Fixture implements AutoCloseable {
        final DataSource source = mock(DataSource.class);
        final Connection connection = mock(Connection.class);
        final PreparedStatement statement = mock(PreparedStatement.class);
        final CollectorTransportHub hub;

        Fixture() throws Exception {
            var metadata = mock(DatabaseMetaData.class);
            when(source.getConnection()).thenReturn(connection);
            when(connection.getAutoCommit()).thenReturn(true);
            when(connection.getMetaData()).thenReturn(metadata);
            when(metadata.supportsBatchUpdates()).thenReturn(true);
            when(connection.prepareStatement(anyString())).thenReturn(statement);
            when(statement.getConnection()).thenReturn(connection);
            hub =
                    new CollectorTransportHub(
                            new JdbcTemplate(source),
                            new TokenCipher(Base64.getEncoder().encodeToString(new byte[32])),
                            JSON,
                            mock(SnapshotPersistence.class),
                            new TransactionTemplate(new DataSourceTransactionManager(source)),
                            "",
                            "",
                            "");
        }

        @Override
        public void close() {
            hub.destroy();
        }
    }
}

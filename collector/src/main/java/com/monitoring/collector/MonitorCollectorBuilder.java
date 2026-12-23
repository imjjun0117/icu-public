package com.monitoring.collector;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.LinkedHashMap;
import java.util.Collections;
import java.util.Properties;
import java.nio.charset.Charset;

// 프로젝트 식별 정보·자원·점검 설정으로 Collector 생성
public final class MonitorCollectorBuilder {
    private static final Charset UTF8 = Charset.forName("UTF-8");
    private String projectId;
    private String instanceId;
    private String token;
    private String environment;
    private String contextPath;
    private final Map<String, String> configuration = new LinkedHashMap<String, String>();
    private final List<MonitorCheck> checks = new ArrayList<MonitorCheck>();
    private final List<DiskTarget> disks = new ArrayList<DiskTarget>();
    private final List<DbPoolMetricsProvider> dbPools = new ArrayList<DbPoolMetricsProvider>();

    // 프로젝트 ID와 인스턴스 ID 설정
    public MonitorCollectorBuilder identity(String project, String instance) {
        projectId = project;
        instanceId = instance;
        return this;
    }

    // Collector 요청 인증 토큰 설정
    public MonitorCollectorBuilder token(String value) {
        token = value;
        return this;
    }

    // JVM 전역 설정을 변경하지 않고 웹앱별 표시 정보 설정
    public MonitorCollectorBuilder attributes(String environment, String contextPath) {
        this.environment = environment;
        this.contextPath = contextPath;
        return this;
    }

    // 기존 프로젝트 설정에서 공통 통신·로그·IP 차단 설정만 복사
    public MonitorCollectorBuilder configuration(Properties properties) {
        for (String key : properties.stringPropertyNames()) {
            if (key.startsWith("monitor.dbpool.") || key.equals("monitor.file.allowed-roots")
                    || key.equals("monitor.tcp.allowed-targets")) configuration.put(key, properties.getProperty(key));
        }
        for (String key :
                new String[] {
                    "monitor.central.url",
                    "monitor.log.allowed-roots",
                    "monitor.websocket.allow-local-ws",
                    "monitor.ip-blocking.enabled"
                }) {
            String value = properties.getProperty(key);
            if (value != null) {
                configuration.put(key, value);
            }
        }
        return this;
    }

    // 인증 정보가 포함되지 않은 초기화 설정 반환
    public Map<String, String> configuration() {
        return Collections.unmodifiableMap(configuration);
    }

    // 프로젝트별 점검 등록
    public MonitorCollectorBuilder check(MonitorCheck value) {
        if (value == null) {
            throw new IllegalArgumentException("CHECK_REQUIRED");
        }
        CheckDirections.directionOf(value);
        checks.add(value);
        return this;
    }

    // 용량을 확인할 디스크 경로 등록
    public MonitorCollectorBuilder disk(File path) {
        return disk(path.getName(), path.getPath(), path);
    }

    // 용량을 확인할 디스크 경로 등록
    public MonitorCollectorBuilder disk(String pathId, String display, File path) {
        disks.add(new DiskTarget(pathId, display, path));
        return this;
    }

    // 지표를 수집할 DB 커넥션 풀 등록
    public MonitorCollectorBuilder dbPool(DbPoolMetricsProvider provider) {
        if (provider != null) {
            dbPools.add(provider);
        }
        return this;
    }

    // 식별 정보와 토큰 검증 후 Collector 생성
    public MonitorRuntime build() {
        if (!valid(projectId) || !valid(instanceId)) {
            throw new IllegalStateException("INVALID_IDENTITY");
        }
        if (token == null || token.getBytes(UTF8).length < 32) {
            throw new IllegalStateException("TOKEN_TOO_SHORT");
        }
        MonitorRuntime runtime =
                new MonitorRuntime(projectId, instanceId, token, checks, disks, dbPools);
        runtime.configureAttributes(environment, contextPath);
        return runtime;
    }

    private boolean valid(String value) {
        return value != null && value.matches("[a-z0-9][a-z0-9._-]{1,63}");
    }

    static final class DiskTarget {
        final String id;
        final String display;
        final File path;

        DiskTarget(String id, String display, File path) {
            this.id = id;
            this.display = display;
            this.path = path;
        }
    }
}

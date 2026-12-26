package com.monitoring.agent.project;

import com.monitoring.agent.security.ProjectAccess;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
final class CollectorPackageController {
    private final JdbcTemplate db;
    private final Path directory;

    CollectorPackageController(JdbcTemplate db, @Value("${icu.collectors:collector/target}") String directory) {
        this.db = db;
        this.directory = Path.of(directory);
    }

    @GetMapping(value="/api/v1/projects/{projectId}/instances/{instanceId}/collector-package", produces="application/zip")
    ResponseEntity<byte[]> download(@PathVariable("projectId") String project,
            @PathVariable("instanceId") String instance, @RequestParam(name="update", defaultValue="false") boolean update)
            throws IOException {
        var rows = db.queryForList("select i.collector_runtime from instances i where project_id=? and instance_id=? and "
                + ProjectAccess.sql("i.project_id"), String.class, project, instance);
        if (rows.isEmpty()) return ResponseEntity.notFound().build();
        String runtime = rows.getFirst();
        String jar = "collector-" + ("BOOT3".equals(runtime) ? "jakarta" : "javax") + "-2.0.0.jar";
        if (!Files.isRegularFile(directory.resolve(jar))) return ResponseEntity.status(503).build();
        var bytes = new ByteArrayOutputStream();
        try (var zip = new ZipOutputStream(bytes)) {
            zip.putNextEntry(new ZipEntry(jar));
            Files.copy(directory.resolve(jar), zip);
            if (update) {
                add(zip, "CHANGELOG.txt", """
                        2.0.0 · ICU 2세대 바이너리 통신 전용. 기존 JSON 수집 서버와 호환되지 않습니다.
                        기존 설정과 프로젝트별 Java 점검을 유지하세요.
                        서버를 중지하고 기존 Collector JAR(예: collector-0.1.0-SNAPSHOT.jar)를 백업 후 제거하세요.
                        같은 위치에 새 JAR 하나만 설치하고 재기동하세요. Boot는 의존성을 교체하고 다시 빌드하세요.
                        ICU 인스턴스에서 연결을 시작한 뒤 버전과 수집 상태를 확인하세요.
                        """);
            } else {
                boolean legacy = "LEGACY".equals(runtime);
                if (legacy) {
                    add(zip, "monitor.properties", """
                            monitor.project-id=%s
                            monitor.instance-id=%s
                            monitor.central.url=wss://icu.example.com/collector/connect
                            monitor.token=
                            # monitor.dbpool.main.bean=dataSource
                            # monitor.disk.webapp.path=/data
                            # monitor.file.allowed-roots=/data,/logs
                            # monitor.tcp.allowed-targets=mail.example.com:587
                            """.formatted(project, instance));
                    add(zip, "web-fragment.xml", """
                            <filter>
                              <filter-name>monitorXlog</filter-name>
                              <filter-class>com.monitoring.collector.servlet.XlogFilter</filter-class>
                              <async-supported>true</async-supported>
                            </filter>
                            <filter-mapping>
                              <filter-name>monitorXlog</filter-name><url-pattern>/*</url-pattern><dispatcher>REQUEST</dispatcher>
                            </filter-mapping>
                            <listener><listener-class>com.monitoring.collector.servlet.XlogRequestListener</listener-class></listener>
                            <servlet>
                              <servlet-name>monitorCollector</servlet-name>
                              <servlet-class>com.monitoring.collector.servlet.MonitorServlet</servlet-class>
                              <init-param><param-name>configLocation</param-name><param-value>/WEB-INF/monitor.properties</param-value></init-param>
                              <load-on-startup>1</load-on-startup>
                            </servlet>
                            <servlet-mapping>
                              <servlet-name>monitorCollector</servlet-name><url-pattern>/monitor/v1/*</url-pattern>
                            </servlet-mapping>
                            """);
                } else {
                    add(zip, "application.yml", """
                            monitor:
                              enabled: true
                              project-id: '%s'
                              instance-id: '%s'
                              central.url: wss://icu.example.com/collector/connect
                              token: ${ICU_COLLECTOR_TOKEN}
                              # dbpool.main.bean: dataSource
                              # disk.webapp.path: /data
                              # file.allowed-roots: /data,/logs
                              # tcp.allowed-targets: mail.example.com:587
                            """.formatted(project, instance));
                }
                add(zip, "README.txt", (legacy
                        ? "WEB-INF/lib에 JAR를 넣고 WEB-INF에 monitor.properties를 두세요. 등록 토큰을 입력하고 web-fragment.xml 내용을 web.xml에 병합하세요."
                        : "Servlet 기반 Spring Boot 프로젝트에 JAR를 의존성으로 추가하고 application.yml을 병합하세요. ICU_COLLECTOR_TOKEN 환경 변수에 등록 토큰을 지정하세요.")
                        + "\nDB마다 dbpool.<식별자>.bean에 Spring DataSource 이름을 지정하세요. 예: dbpool.main.bean, dbpool.history.bean"
                        + "\n토큰은 저장소에 올리지 마세요. 배포 후 ICU 프로젝트 관리에서 수집 연결을 시작하세요.");
            }
        }
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "no-store")
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=collector-" + project + "-" + instance
                        + (update ? "-update.zip" : "-install.zip")).body(bytes.toByteArray());
    }

    private static void add(ZipOutputStream zip, String name, String content) throws IOException {
        zip.putNextEntry(new ZipEntry(name));
        zip.write(content.getBytes(StandardCharsets.UTF_8));
    }
}

package com.monitoring.collector;

import com.monitoring.wire.CollectorWire;
import java.util.Collections;
import java.util.Map;

// Collector 실행 환경의 호환성 확인
public final class CollectorCompatibilityProbe {
    private CollectorCompatibilityProbe() {}

    public static void main(String[] args) {
        MonitorRuntime runtime =
                new MonitorCollectorBuilder()
                        .identity("runtime-probe", "java-probe")
                        .token("compatibility-probe-token-32-bytes")
                        .build();
        try {
            Map<String, Object> info = runtime.info();
            Map<String, Object> snapshot = runtime.snapshot();
            if (!"1.0".equals(info.get("schema_version"))
                    || snapshot.get("jvm") == null
                    || snapshot.get("system") == null) {
                throw new IllegalStateException("AGENT_COMPATIBILITY_PROBE_FAILED");
            }
            byte[] event = CollectorWire.xlog(1L, 0L, "GET", "/probe", null, 200);
            byte[] batch = CollectorWire.batch(Collections.singletonList(event), 0);
            if (!"xlog".equals(CollectorWire.decode(batch).get("type"))
                    || !info.equals(CollectorWire.decode(CollectorWire.encode(info)))) {
                throw new IllegalStateException("WIRE_COMPATIBILITY_PROBE_FAILED");
            }
            System.out.println("collector compatibility probe passed");
        } finally {
            runtime.shutdown();
        }
    }
}

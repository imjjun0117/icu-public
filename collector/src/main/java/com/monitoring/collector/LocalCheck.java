package com.monitoring.collector;

import com.google.gson.JsonObject;
import java.io.File;
import java.util.Collections;
import java.util.concurrent.TimeUnit;

// ICU는 검사 대상을 지정하고, 허용 범위는 해당 서버의 설정으로만 결정한다.
final class LocalCheck {
    static Object run(JsonObject request, CollectorConfiguration config) {
        try {
            String type = request.get("local_type").getAsString();
            String target = request.get("target").getAsString();
            int timeout = request.get("seconds").getAsInt();
            if (target.isEmpty() || target.contains("${") || timeout < 1 || timeout > 30) return denied();
            DeclarativeCheckSpec spec;
            if ("TCP".equals(type)) {
                boolean allowed = false;
                for (String item : config.get("monitor.tcp.allowed-targets", "").split(",")) {
                    if (item.trim().equalsIgnoreCase(target)) allowed = true;
                }
                if (!allowed || !target.matches("[a-zA-Z0-9._-]+:[0-9]{1,5}")) return denied();
                int colon = target.lastIndexOf(':');
                spec = DeclarativeCheckSpec.tcp("local", type, CheckCategory.INTERNAL, null,
                        target.substring(0, colon), target.substring(colon+1), timeout*1000);
            } else {
                if (!"FILE".equals(type) && !"DIRECTORY".equals(type)) return denied();
                File file = new File(target);
                if (!file.isAbsolute() || target.startsWith("//") || target.startsWith("\\\\")) return denied();
                boolean allowed = false;
                for (String root : config.get("monitor.file.allowed-roots", "").split(",")) {
                    File base = new File(root.trim());
                    if (base.isAbsolute() && file.toPath().normalize().startsWith(base.toPath().normalize())
                            && file.getCanonicalFile().toPath().startsWith(base.getCanonicalFile().toPath())) {
                        allowed = true;
                        break;
                    }
                }
                if (!allowed) return denied();
                String path = file.getCanonicalPath();
                if (path.contains("${")) return denied();
                int minutes = request.get("minutes").getAsInt();
                if (minutes < 0 || minutes > 10080) return denied();
                spec = DeclarativeCheckSpec.path("local", type, CheckCategory.INTERNAL, null, type, path,
                        minutes == 0 ? null : Long.valueOf(TimeUnit.MINUTES.toMillis(minutes)));
            }
            TemplateResolver literal = new TemplateResolver(Collections.<String,String>emptyMap(), null);
            return new DeclarativeMonitorCheck(spec, literal)
                    .execute(new CheckContext(System.currentTimeMillis()+timeout*1000L));
        } catch (Exception invalid) {
            return denied();
        }
    }

    private static Object denied() {
        return Collections.singletonMap("code","TARGET_NOT_ALLOWED");
    }
}

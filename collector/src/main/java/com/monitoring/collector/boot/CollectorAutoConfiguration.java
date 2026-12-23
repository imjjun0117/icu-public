package com.monitoring.collector.boot;

import com.monitoring.collector.servlet.MonitorServlet;
import com.monitoring.collector.servlet.XlogFilter;
import com.monitoring.collector.servlet.XlogRequestListener;
import java.util.HashMap;
import java.util.Map;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.boot.web.servlet.ServletListenerRegistrationBean;
import org.springframework.boot.web.servlet.ServletRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.core.Ordered;
import org.springframework.core.env.Environment;

@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@ConditionalOnProperty(name = "monitor.enabled", havingValue = "true")
public class CollectorAutoConfiguration {
    @Bean
    public ServletRegistrationBean<MonitorServlet> monitorCollector(Environment env) {
        Map<String,String> values = new HashMap<String,String>();
        for (Map.Entry<String,String> entry : Binder.get(env)
                .bind("monitor", Bindable.mapOf(String.class, String.class)).get().entrySet()) {
            values.put("monitor." + entry.getKey(), entry.getValue());
        }
        ServletRegistrationBean<MonitorServlet> bean =
                new ServletRegistrationBean<MonitorServlet>(new MonitorServlet(values), "/monitor/v1/*");
        bean.setName("monitorCollector");
        bean.setLoadOnStartup(1);
        return bean;
    }

    @Bean
    public FilterRegistrationBean<XlogFilter> monitorXlog() {
        FilterRegistrationBean<XlogFilter> bean = new FilterRegistrationBean<XlogFilter>();
        bean.setFilter(new XlogFilter());
        bean.setName("monitorXlog");
        bean.addUrlPatterns("/*");
        bean.setAsyncSupported(true);
        bean.setDispatcherTypes(javax.servlet.DispatcherType.REQUEST);
        bean.setOrder(Ordered.HIGHEST_PRECEDENCE);
        return bean;
    }

    @Bean
    public ServletListenerRegistrationBean<XlogRequestListener> monitorRequestListener() {
        return new ServletListenerRegistrationBean<XlogRequestListener>(new XlogRequestListener());
    }
}

package com.monitoring.collector;

import static org.junit.Assert.*;

import com.google.gson.JsonObject;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Test;

public class ManagedHttpRequestTest {
    @Test
    public void checksTheBodyWithoutFollowingRedirects() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        final AtomicInteger hits = new AtomicInteger();
        server.createContext("/",new HttpHandler() {
            public void handle(HttpExchange exchange) throws IOException {
                hits.incrementAndGet();
                if ("/redirect".equals(exchange.getRequestURI().getPath())) {
                    exchange.getResponseHeaders().add("Location","/data");
                    exchange.sendResponseHeaders(302,-1);
                } else {
                    byte[] response="{\"rows\":[{\"count\":3}]}".getBytes("UTF-8");
                    exchange.sendResponseHeaders(200,response.length);
                    exchange.getResponseBody().write(response);
                }
                exchange.close();
            }
        });
        server.start();
        try {
            String origin="http://127.0.0.1:"+server.getAddress().getPort();
            JsonObject spec=new JsonObject();
            spec.addProperty("origin",origin);
            spec.addProperty("method","GET");
            spec.addProperty("url",origin+"/data");
            spec.addProperty("timeout",2);
            spec.add("headers",new JsonObject());
            spec.addProperty("kind","JSON");
            spec.addProperty("path","$.rows.0.count");
            spec.addProperty("operator",">=");
            spec.addProperty("expected","2");
            Map<String,Object> response=ManagedHttpRequest.run(spec);
            assertEquals(Boolean.TRUE,response.get("valid"));
            assertEquals("3",response.get("actual"));
            spec.addProperty("url",origin+"/redirect");
            assertEquals(Integer.valueOf(302),ManagedHttpRequest.run(spec).get("status_code"));
            spec.addProperty("origin","https://example.com");
            assertEquals("REQUEST_FAILED",ManagedHttpRequest.run(spec).get("code"));
            assertEquals(2,hits.get());
            spec.addProperty("kind","XML");
            spec.addProperty("path","/data/code");
            assertEquals("00", ManagedHttpRequest.extract(spec,"<data><code>00</code></data>"));
            assertNull(ManagedHttpRequest.extract(spec,"<data/>"));
        } finally { server.stop(0); }
    }
}

package com.monitoring.agent.web;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

// 화면 경로 요청을 SPA 진입 페이지로 연결
@Controller
public final class SpaController {
    @GetMapping({
        "/resources",
        "/projects",
        "/projects/**",
        "/instances",
        "/incidents",
        "/incidents/**",
        "/api-monitoring",
        "/xlog",
        "/logs",
        "/certificates",
        "/notices",
        "/notices/{id}",
        "/settings/**"
    })
    String applicationRoute() {
        return "forward:/index.html";
    }
}

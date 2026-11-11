package com.monitoring.agent.security;

import org.springframework.http.HttpStatus;

// 가입 신청 상태 충돌과 본인 확인 오류 전달
public class RegistrationException extends RuntimeException {
    private final HttpStatus status;

    public RegistrationException(HttpStatus status, String code) {
        super(code);
        this.status = status;
    }

    public HttpStatus status() {
        return status;
    }
}

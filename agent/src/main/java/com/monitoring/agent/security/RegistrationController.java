package com.monitoring.agent.security;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;

// 공개 신청은 본인 증명으로 제한하고 관리자 심사는 보안 필터에서 별도 차단
@RestController
public class RegistrationController {
    private final RegistrationService registrations;

    RegistrationController(RegistrationService registrations) {
        this.registrations = registrations;
    }

    @PostMapping("/api/v1/registrations")
    @ResponseStatus(HttpStatus.CREATED)
    RegistrationService.Application submit(
            @RequestBody RegistrationService.Submission value, HttpServletRequest request) {
        return registrations.submit(value, request);
    }

    @GetMapping("/api/v1/registrations/current")
    RegistrationService.Application current(HttpServletRequest request) {
        return registrations.current(request);
    }

    @PutMapping("/api/v1/registrations/current")
    RegistrationService.Application resubmit(
            @RequestBody RegistrationService.Submission value, HttpServletRequest request) {
        return registrations.resubmit(value, request);
    }

    @GetMapping("/api/v1/settings/registrations")
    RegistrationService.ApplicationPage list(
            @RequestParam(name = "page", defaultValue = "0") int page,
            @RequestParam(name = "size", defaultValue = "50") int size,
            @RequestParam(name = "status", defaultValue = "PENDING") String status,
            @RequestParam(name = "q", defaultValue = "") String q) {
        return registrations.list(page, size, status, q);
    }

    @PostMapping("/api/v1/settings/registrations/{id}/approve")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void approve(
            @PathVariable("id") long id,
            @RequestBody RegistrationService.Approval value,
            Principal principal) {
        registrations.approve(id, value, principal.getName());
    }

    @PostMapping("/api/v1/settings/registrations/{id}/reject")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void reject(
            @PathVariable("id") long id,
            @RequestBody RegistrationService.Rejection value,
            Principal principal) {
        registrations.reject(id, value, principal.getName());
    }
}

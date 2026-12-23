package com.monitoring.agent.check;

import java.util.List;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/v1/projects/{projectId}/instances/{instanceId}")
final class ManagedApiController {
    private final ManagedApiService service;

    ManagedApiController(ManagedApiService service) {
        this.service = service;
    }

    @GetMapping("/api-origins")
    List<String> origins(@PathVariable("projectId") String project, @PathVariable("instanceId") String instance) {
        return service.origins(project,instance);
    }

    @PutMapping("/api-origins")
    List<String> origins(@PathVariable("projectId") String project, @PathVariable("instanceId") String instance,
            @RequestBody List<String> origins) {
        service.origins(project,instance,origins);
        return origins;
    }

    @GetMapping("/api-requests/{checkId}/responses")
    Map<String,Object> response(@PathVariable("projectId") String project, @PathVariable("instanceId") String instance,
            @PathVariable("checkId") String id, @RequestParam("checkedAt") java.time.Instant time) {
        return service.response(project,instance,id,time);
    }

    @GetMapping("/api-requests/available")
    List<Map<String,Object>> available(@PathVariable("projectId") String project, @PathVariable("instanceId") String instance) {
        return service.available(project, instance);
    }

    @GetMapping("/api-requests")
    List<JsonNode> list(@PathVariable("projectId") String project, @PathVariable("instanceId") String instance) {
        return service.list(project,instance);
    }

    @PutMapping("/api-requests")
    JsonNode save(@PathVariable("projectId") String project, @PathVariable("instanceId") String instance,
            @RequestBody ApiRequestDefinition request) {
        return service.save(project,instance,request);
    }

    @DeleteMapping("/api-requests/{checkId}")
    ResponseEntity<Void> delete(@PathVariable("projectId") String project, @PathVariable("instanceId") String instance,
            @PathVariable("checkId") String id, @RequestParam("revision") int revision) {
        service.delete(project,instance,id,revision);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/api-requests/test")
    ResponseEntity<?> test(@PathVariable("projectId") String project, @PathVariable("instanceId") String instance,
            @RequestBody ApiRequestDefinition request) {
        try {
            return ResponseEntity.ok(service.execute(project,instance,request,true));
        } catch (IllegalArgumentException | NullPointerException invalid) {
            return invalid(invalid);
        } catch (Exception failed) {
            String code=String.valueOf(failed.getMessage());
            return ResponseEntity.status(502).body(Map.of("code",List.of("COLLECTOR_DISCONNECTED",
                    "TARGET_NOT_ALLOWED","ASSERTION_BODY_TRUNCATED","COLLECTOR_UPDATE_REQUIRED","TOKEN_REQUEST_FAILED","COLLECTOR_BUSY","RESPONSE_TOO_LARGE","REQUEST_TIMEOUT")
                    .contains(code)?code:"REQUEST_FAILED"));
        }
    }

    @ExceptionHandler({IllegalArgumentException.class,NullPointerException.class})
    ResponseEntity<?> invalid(RuntimeException e) {
        String code=String.valueOf(e.getMessage());
        return ResponseEntity.badRequest().body(Map.of("code",List.of("MISSING_VARIABLE","STALE_API","ORIGIN_NOT_ALLOWED",
                "SECRET_REQUIRED","INVALID_JSON").contains(code)?code:"INVALID_API_REQUEST"));
    }
}

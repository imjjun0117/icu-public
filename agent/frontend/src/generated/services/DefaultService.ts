/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { ActionStatus } from '../models/ActionStatus';
import type { ApiOrigins } from '../models/ApiOrigins';
import type { ApiRequestConfig } from '../models/ApiRequestConfig';
import type { ApiRequestList } from '../models/ApiRequestList';
import type { ApiTestResult } from '../models/ApiTestResult';
import type { AuditPage } from '../models/AuditPage';
import type { CertificatePage } from '../models/CertificatePage';
import type { CertificateWrite } from '../models/CertificateWrite';
import type { CheckPage } from '../models/CheckPage';
import type { CheckSettingsWrite } from '../models/CheckSettingsWrite';
import type { CollectorEventPage } from '../models/CollectorEventPage';
import type { ConnectionState } from '../models/ConnectionState';
import type { Dashboard } from '../models/Dashboard';
import type { DbPoolResponse } from '../models/DbPoolResponse';
import type { Identifier } from '../models/Identifier';
import type { Incident } from '../models/Incident';
import type { IncidentAction } from '../models/IncidentAction';
import type { IncidentDetail } from '../models/IncidentDetail';
import type { IncidentEvidence } from '../models/IncidentEvidence';
import type { IncidentPage } from '../models/IncidentPage';
import type { IncidentRules } from '../models/IncidentRules';
import type { InstancePage } from '../models/InstancePage';
import type { InstanceThresholdCertificate } from '../models/InstanceThresholdCertificate';
import type { InstanceThresholdSettings } from '../models/InstanceThresholdSettings';
import type { InstanceThresholdWrite } from '../models/InstanceThresholdWrite';
import type { InstanceUpdate } from '../models/InstanceUpdate';
import type { InstanceWrite } from '../models/InstanceWrite';
import type { IpBlocks } from '../models/IpBlocks';
import type { IpBlockWrite } from '../models/IpBlockWrite';
import type { LoginRequest } from '../models/LoginRequest';
import type { LogRead } from '../models/LogRead';
import type { LogSource } from '../models/LogSource';
import type { LogWrite } from '../models/LogWrite';
import type { ManagedMenu } from '../models/ManagedMenu';
import type { ManagedRole } from '../models/ManagedRole';
import type { MenuCreate } from '../models/MenuCreate';
import type { MenuPermission } from '../models/MenuPermission';
import type { MenuWrite } from '../models/MenuWrite';
import type { NoticeDetail } from '../models/NoticeDetail';
import type { NoticePage } from '../models/NoticePage';
import type { PermissionWrite } from '../models/PermissionWrite';
import type { ProjectPage } from '../models/ProjectPage';
import type { ProjectWrite } from '../models/ProjectWrite';
import type { ResourceResponse } from '../models/ResourceResponse';
import type { RoleUser } from '../models/RoleUser';
import type { RoleWrite } from '../models/RoleWrite';
import type { RuleWorkspace } from '../models/RuleWorkspace';
import type { ServiceProfileWrite } from '../models/ServiceProfileWrite';
import type { SessionUser } from '../models/SessionUser';
import type { SmtpSettings } from '../models/SmtpSettings';
import type { SmtpSettingsWrite } from '../models/SmtpSettingsWrite';
import type { SmtpTestResult } from '../models/SmtpTestResult';
import type { Status } from '../models/Status';
import type { TargetRule } from '../models/TargetRule';
import type { TemporaryPassword } from '../models/TemporaryPassword';
import type { Threshold } from '../models/Threshold';
import type { UserPage } from '../models/UserPage';
import type { UserWrite } from '../models/UserWrite';
import type { XlogPage } from '../models/XlogPage';
import type { XlogRequest } from '../models/XlogRequest';
import type { XlogSettings } from '../models/XlogSettings';
import type { CancelablePromise } from '../core/CancelablePromise';
import { OpenAPI } from '../core/OpenAPI';
import { request as __request } from '../core/request';
export class DefaultService {
    /**
     * @returns SmtpSettings Global SMTP settings without the saved password
     * @throws ApiError
     */
    public static getSmtpSettings(): CancelablePromise<SmtpSettings> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/settings/smtp',
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns SmtpSettings Saved SMTP settings; an omitted password preserves the saved secret
     * @throws ApiError
     */
    public static saveSmtpSettings({
        requestBody,
    }: {
        requestBody: SmtpSettingsWrite,
    }): CancelablePromise<SmtpSettings> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/settings/smtp',
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns SmtpTestResult Connection result for the supplied unsaved settings
     * @throws ApiError
     */
    public static testSmtpConnection({
        requestBody,
    }: {
        requestBody: SmtpSettingsWrite,
    }): CancelablePromise<SmtpTestResult> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/settings/smtp/connect',
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns SmtpTestResult Result of one explicitly requested test email
     * @throws ApiError
     */
    public static sendSmtpTestMail({
        requestBody,
    }: {
        requestBody: {
            settings: SmtpSettingsWrite;
            recipient: string;
        },
    }): CancelablePromise<SmtpTestResult> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/settings/smtp/send-test',
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns IncidentPage Project-scoped incident ledger, ordered by first detection
     * @throws ApiError
     */
    public static listIncidents({
        instance,
        days,
        resolution,
        project,
        state = 'ACTIVE',
        page,
        size = 50,
    }: {
        instance?: string,
        days?: 1 | 7 | 30,
        resolution?: 'ALL' | 'PENDING' | 'RESOLVED' | 'FALSE_POSITIVE',
        project?: string,
        state?: '' | 'ACTIVE' | 'OPEN' | 'ACKNOWLEDGED' | 'IN_PROGRESS' | 'RECOVERED' | 'MONITORING_STOPPED',
        page?: number,
        size?: number,
    }): CancelablePromise<IncidentPage> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/incidents',
            query: {
                'instance': instance,
                'days': days,
                'resolution': resolution,
                'project': project,
                'state': state,
                'page': page,
                'size': size,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns IncidentDetail Incident with latest 100 lifecycle events and eligible assignees
     * @throws ApiError
     */
    public static getIncident({
        id,
    }: {
        id: number,
    }): CancelablePromise<IncidentDetail> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/incidents/{id}',
            path: {
                'id': id,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
            },
        });
    }
    /**
     * @returns Incident Updated incident; recovery is controlled by observed health, not manual actions
     * @throws ApiError
     */
    public static actOnIncident({
        id,
        requestBody,
    }: {
        id: number,
        requestBody: IncidentAction,
    }): CancelablePromise<Incident> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/incidents/{id}/actions',
            path: {
                'id': id,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
                409: `Resource conflict`,
            },
        });
    }
    /**
     * @returns IncidentEvidence Bounded stored evidence; logs require log access, configuration audit requires admin
     * @throws ApiError
     */
    public static getIncidentEvidence({
        id,
        at,
    }: {
        id: number,
        /**
         * Anchor time; defaults to first detection. Returns 15 minutes before and after.
         */
        at?: string,
    }): CancelablePromise<IncidentEvidence> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/incidents/{id}/evidence',
            path: {
                'id': id,
            },
            query: {
                'at': at,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
            },
        });
    }
    /**
     * @returns XlogPage Retained collected requests in the permitted project scope, not total traffic.
     * @throws ApiError
     */
    public static getXlog({
        chart = false,
        search = '',
        includeTimings = true,
        project = '',
        instance = '',
        minutes = 60,
        path = '',
        errorsOnly = false,
        beforeId,
        afterId,
        page,
        size = 20,
    }: {
        /**
         * Return compact points instead of full request rows.
         */
        chart?: boolean,
        /**
         * Case-insensitive path or client IP filter. Complete addresses match exactly.
         */
        search?: string,
        /**
         * When false, skip average and P95 aggregation and return null for average_ms and p95_ms. Counts and time-window filters remain exact.
         */
        includeTimings?: boolean,
        project?: string,
        instance?: string,
        minutes?: number,
        path?: string,
        errorsOnly?: boolean,
        beforeId?: number,
        /**
         * Return chart items newer than this ID while keeping the full-period summary. Cannot be combined with page or beforeId.
         */
        afterId?: number,
        /**
         * Zero-based request-list page. Omit to return all retained requests matching the time period and filters for the chart.
         */
        page?: number,
        size?: 20 | 50 | 100,
    }): CancelablePromise<XlogPage> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/xlog',
            query: {
                'chart': chart,
                'search': search,
                'include_timings': includeTimings,
                'project': project,
                'instance': instance,
                'minutes': minutes,
                'path': path,
                'errorsOnly': errorsOnly,
                'beforeId': beforeId,
                'afterId': afterId,
                'page': page,
                'size': size,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * Fetch up to six comma-separated IDs or page within a fixed time window and maximum ID.
     * @returns XlogRequest Authorized retained request rows.
     * @throws ApiError
     */
    public static getXlogRows({
        project,
        instance,
        ids,
        fromMs,
        toMs,
        maxId,
        path = '',
        search = '',
        errorsOnly = false,
        slow = false,
        sort = 'started_at',
        asc = false,
        page,
        size = 20,
    }: {
        project: string,
        instance: string,
        ids?: string,
        fromMs?: number,
        toMs?: number,
        maxId?: number,
        path?: string,
        search?: string,
        errorsOnly?: boolean,
        slow?: boolean,
        sort?: 'started_at' | 'duration_ms',
        asc?: boolean,
        page?: number,
        size?: 20 | 50 | 100,
    }): CancelablePromise<Array<XlogRequest>> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/xlog/rows',
            query: {
                'project': project,
                'instance': instance,
                'ids': ids,
                'fromMs': fromMs,
                'toMs': toMs,
                'maxId': maxId,
                'path': path,
                'search': search,
                'errorsOnly': errorsOnly,
                'slow': slow,
                'sort': sort,
                'asc': asc,
                'page': page,
                'size': size,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns ApiOrigins Success
     * @throws ApiError
     */
    public static getApiOrigins({
        instanceId,
        projectId,
    }: {
        instanceId: string,
        projectId: string,
    }): CancelablePromise<ApiOrigins> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects/{projectId}/instances/{instanceId}/api-origins',
            path: {
                'instanceId': instanceId,
                'projectId': projectId,
            },
            errors: {
                400: `Invalid request or stale revision`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns ApiOrigins Success
     * @throws ApiError
     */
    public static saveApiOrigins({
        instanceId,
        projectId,
        requestBody,
    }: {
        instanceId: string,
        projectId: string,
        requestBody: ApiOrigins,
    }): CancelablePromise<ApiOrigins> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/projects/{projectId}/instances/{instanceId}/api-origins',
            path: {
                'instanceId': instanceId,
                'projectId': projectId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request or stale revision`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns binary Collector installation or update
     * @throws ApiError
     */
    public static downloadCollector({
        projectId,
        instanceId,
        update = false,
    }: {
        projectId: string,
        instanceId: string,
        update?: boolean,
    }): CancelablePromise<Blob> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects/{projectId}/instances/{instanceId}/collector-package',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            query: {
                'update': update,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Unknown instance`,
                503: `Collector unavailable`,
            },
        });
    }
    /**
     * @returns any Retained response or empty object
     * @throws ApiError
     */
    public static getCheckResponse({
        instanceId,
        projectId,
        checkId,
        checkedAt,
    }: {
        instanceId: string,
        projectId: string,
        checkId: string,
        checkedAt: string,
    }): CancelablePromise<{
        body?: string;
        truncated?: boolean;
    }> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects/{projectId}/instances/{instanceId}/api-requests/{checkId}/responses',
            path: {
                'instanceId': instanceId,
                'projectId': projectId,
                'checkId': checkId,
            },
            query: {
                'checkedAt': checkedAt,
            },
            errors: {
                400: `Invalid timestamp`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns any Success
     * @throws ApiError
     */
    public static availableChecks({
        instanceId,
        projectId,
    }: {
        instanceId: string,
        projectId: string,
    }): CancelablePromise<Array<{
        id: string;
        name: string;
    }>> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects/{projectId}/instances/{instanceId}/api-requests/available',
            path: {
                'instanceId': instanceId,
                'projectId': projectId,
            },
            errors: {
                400: `Invalid request or stale revision`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns ApiRequestList Success
     * @throws ApiError
     */
    public static listApiRequests({
        instanceId,
        projectId,
    }: {
        instanceId: string,
        projectId: string,
    }): CancelablePromise<ApiRequestList> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects/{projectId}/instances/{instanceId}/api-requests',
            path: {
                'instanceId': instanceId,
                'projectId': projectId,
            },
            errors: {
                400: `Invalid request or stale revision`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns ApiRequestConfig Success
     * @throws ApiError
     */
    public static saveApiRequest({
        instanceId,
        projectId,
        requestBody,
    }: {
        instanceId: string,
        projectId: string,
        requestBody: ApiRequestConfig,
    }): CancelablePromise<ApiRequestConfig> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/projects/{projectId}/instances/{instanceId}/api-requests',
            path: {
                'instanceId': instanceId,
                'projectId': projectId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request or stale revision`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns ApiTestResult Success
     * @throws ApiError
     */
    public static testApiRequest({
        instanceId,
        projectId,
        requestBody,
    }: {
        instanceId: string,
        projectId: string,
        requestBody: ApiRequestConfig,
    }): CancelablePromise<ApiTestResult> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/projects/{projectId}/instances/{instanceId}/api-requests/test',
            path: {
                'instanceId': instanceId,
                'projectId': projectId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request or stale revision`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns void
     * @throws ApiError
     */
    public static deleteApiRequest({
        instanceId,
        projectId,
        checkId,
        revision,
    }: {
        instanceId: string,
        projectId: string,
        checkId: string,
        revision: number,
    }): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'DELETE',
            url: '/projects/{projectId}/instances/{instanceId}/api-requests/{checkId}',
            path: {
                'instanceId': instanceId,
                'projectId': projectId,
                'checkId': checkId,
            },
            query: {
                'revision': revision,
            },
            errors: {
                400: `Invalid request or stale revision`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns XlogSettings Success
     * @throws ApiError
     */
    public static getXlogSettings({
        instanceId,
        projectId,
    }: {
        instanceId: string,
        projectId: string,
    }): CancelablePromise<XlogSettings> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects/{projectId}/instances/{instanceId}/xlog-settings',
            path: {
                'instanceId': instanceId,
                'projectId': projectId,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns XlogSettings Success
     * @throws ApiError
     */
    public static saveXlogSettings({
        instanceId,
        projectId,
        requestBody,
    }: {
        instanceId: string,
        projectId: string,
        requestBody: XlogSettings,
    }): CancelablePromise<XlogSettings> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/projects/{projectId}/instances/{instanceId}/xlog-settings',
            path: {
                'instanceId': instanceId,
                'projectId': projectId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns IpBlocks Administrator-only instance block list and Collector application status.
     * @throws ApiError
     */
    public static getIpBlocks({
        projectId,
        instanceId,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
    }): CancelablePromise<IpBlocks> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects/{projectId}/instances/{instanceId}/ip-blocks',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
            },
        });
    }
    /**
     * @returns IpBlocks Desired list saved. Poll GET for Collector acknowledgement.
     * @throws ApiError
     */
    public static updateIpBlock({
        projectId,
        instanceId,
        requestBody,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
        requestBody: IpBlockWrite,
    }): CancelablePromise<IpBlocks> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/projects/{projectId}/instances/{instanceId}/ip-blocks',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
                409: `Resource conflict`,
            },
        });
    }
    /**
     * @returns ConnectionState Success
     * @throws ApiError
     */
    public static getConnection({
        projectId,
        instanceId,
    }: {
        projectId: string,
        instanceId: string,
    }): CancelablePromise<ConnectionState> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects/{projectId}/instances/{instanceId}/connection',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns ConnectionState Success
     * @throws ApiError
     */
    public static startConnection({
        projectId,
        instanceId,
    }: {
        projectId: string,
        instanceId: string,
    }): CancelablePromise<ConnectionState> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/projects/{projectId}/instances/{instanceId}/connection/start',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns ConnectionState Success
     * @throws ApiError
     */
    public static stopConnection({
        projectId,
        instanceId,
    }: {
        projectId: string,
        instanceId: string,
    }): CancelablePromise<ConnectionState> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/projects/{projectId}/instances/{instanceId}/connection/stop',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns CollectorEventPage Success
     * @throws ApiError
     */
    public static getCollectorEvents({
        projectId,
        instanceId,
        kind = 'XLOG',
        beforeId,
    }: {
        projectId: string,
        instanceId: string,
        kind?: 'XLOG' | 'LOG',
        beforeId?: number,
    }): CancelablePromise<CollectorEventPage> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects/{projectId}/instances/{instanceId}/events',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            query: {
                'kind': kind,
                'beforeId': beforeId,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns ManagedRole Success
     * @throws ApiError
     */
    public static listRoles(): CancelablePromise<Array<ManagedRole>> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/settings/roles',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
                409: `Resource conflict`,
            },
        });
    }
    /**
     * @returns any Success
     * @throws ApiError
     */
    public static createRole({
        requestBody,
    }: {
        requestBody: RoleWrite,
    }): CancelablePromise<any> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/settings/roles',
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
                409: `Resource conflict`,
            },
        });
    }
    /**
     * @returns void
     * @throws ApiError
     */
    public static updateRole({
        roleId,
        requestBody,
    }: {
        roleId: string,
        requestBody: RoleWrite,
    }): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/settings/roles/{roleId}',
            path: {
                'roleId': roleId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
                409: `Resource conflict`,
            },
        });
    }
    /**
     * @returns void
     * @throws ApiError
     */
    public static deleteRole({
        roleId,
    }: {
        roleId: string,
    }): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'DELETE',
            url: '/settings/roles/{roleId}',
            path: {
                'roleId': roleId,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
                409: `Resource conflict`,
            },
        });
    }
    /**
     * @returns RoleUser Success
     * @throws ApiError
     */
    public static listRoleUsers({
        roleId,
    }: {
        roleId: string,
    }): CancelablePromise<Array<RoleUser>> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/settings/roles/{roleId}/users',
            path: {
                'roleId': roleId,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
                409: `Resource conflict`,
            },
        });
    }
    /**
     * @returns void
     * @throws ApiError
     */
    public static assignRoleUsers({
        roleId,
        requestBody,
    }: {
        roleId: string,
        requestBody: Array<string>,
    }): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/settings/roles/{roleId}/users',
            path: {
                'roleId': roleId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
                409: `Resource conflict`,
            },
        });
    }
    /**
     * @returns ManagedMenu Success
     * @throws ApiError
     */
    public static listMenus(): CancelablePromise<Array<ManagedMenu>> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/settings/menus',
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns ManagedMenu Created shortcut or group
     * @throws ApiError
     */
    public static createMenu({
        requestBody,
    }: {
        requestBody: MenuCreate,
    }): CancelablePromise<ManagedMenu> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/settings/menus',
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns void
     * @throws ApiError
     */
    public static updateMenu({
        menuId,
        requestBody,
    }: {
        menuId: string,
        requestBody: MenuWrite,
    }): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/settings/menus/{menuId}',
            path: {
                'menuId': menuId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns MenuPermission Success
     * @throws ApiError
     */
    public static listPermissions(): CancelablePromise<Array<MenuPermission>> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/settings/permissions',
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns void
     * @throws ApiError
     */
    public static updatePermissions({
        role,
        requestBody,
    }: {
        role: string,
        requestBody: Array<PermissionWrite>,
    }): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/settings/permissions/{role}',
            path: {
                'role': role,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns LogSource Configured log files (administrator or assigned operator only)
     * @throws ApiError
     */
    public static listLogs({
        projectId,
        instanceId,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
    }): CancelablePromise<Array<LogSource>> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects/{projectId}/instances/{instanceId}/logs',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns any Created
     * @throws ApiError
     */
    public static createLog({
        projectId,
        instanceId,
        requestBody,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
        requestBody: LogWrite,
    }): CancelablePromise<{
        log_id: number;
    }> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/projects/{projectId}/instances/{instanceId}/logs',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns any Updated
     * @throws ApiError
     */
    public static updateLog({
        projectId,
        instanceId,
        logId,
        requestBody,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
        logId: number,
        requestBody: LogWrite,
    }): CancelablePromise<any> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/projects/{projectId}/instances/{instanceId}/logs/{logId}',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
                'logId': logId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns LogRead Bounded raw text; on-demand shared polling, never persisted
     * @throws ApiError
     */
    public static readLog({
        projectId,
        instanceId,
        logId,
        cursor,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
        logId: number,
        cursor?: string,
    }): CancelablePromise<LogRead> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects/{projectId}/instances/{instanceId}/logs/{logId}/read',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
                'logId': logId,
            },
            query: {
                'cursor': cursor,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns void
     * @throws ApiError
     */
    public static login({
        formData,
    }: {
        formData: LoginRequest,
    }): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/session/login',
            formData: formData,
            mediaType: 'application/x-www-form-urlencoded',
            errors: {
                302: `Login succeeded and redirects to the SPA root`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns void
     * @throws ApiError
     */
    public static logout(): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/session/logout',
        });
    }
    /**
     * @returns SessionUser Current session
     * @throws ApiError
     */
    public static getSession(): CancelablePromise<SessionUser> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/session/me',
            errors: {
                401: `Authentication failed`,
            },
        });
    }
    /**
     * @returns UserPage Administrator user list without credentials
     * @throws ApiError
     */
    public static listUsers({
        page,
        size = 50,
    }: {
        page?: number,
        size?: number,
    }): CancelablePromise<UserPage> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/settings/users',
            query: {
                'page': page,
                'size': size,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns TemporaryPassword Account issued
     * @throws ApiError
     */
    public static createUser({
        requestBody,
    }: {
        requestBody: UserWrite,
    }): CancelablePromise<TemporaryPassword> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/settings/users',
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                409: `Resource conflict`,
            },
        });
    }
    /**
     * @returns TemporaryPassword Temporary password issued
     * @throws ApiError
     */
    public static resetUserPassword({
        username,
    }: {
        username: string,
    }): CancelablePromise<TemporaryPassword> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/settings/users/{username}/reset-password',
            path: {
                'username': username,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns void
     * @throws ApiError
     */
    public static updateUser({
        username,
        requestBody,
    }: {
        username: string,
        requestBody: UserWrite,
    }): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/settings/users/{username}',
            path: {
                'username': username,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
                409: `Resource conflict`,
            },
        });
    }
    /**
     * @returns AuditPage Configuration changes and request outcomes, without secrets
     * @throws ApiError
     */
    public static listAudit({
        page,
        size = 50,
        project,
        actor,
        kind,
        days,
        outcome,
        q,
        ascending,
    }: {
        page?: number,
        size?: number,
        project?: string,
        actor?: string,
        kind?: 'all' | 'changes' | 'logs' | 'requests',
        days?: number,
        outcome?: string,
        q?: string,
        ascending?: boolean,
    }): CancelablePromise<AuditPage> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/settings/audit',
            query: {
                'page': page,
                'size': size,
                'project': project,
                'actor': actor,
                'kind': kind,
                'days': days,
                'outcome': outcome,
                'q': q,
                'ascending': ascending,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns Dashboard Dashboard summary
     * @throws ApiError
     */
    public static getDashboard({
        project = '',
        instance = '',
        period = '24h',
        includeHistory = true,
    }: {
        project?: string,
        instance?: string,
        period?: '5m' | '15m' | '1h' | '24h' | '7d' | '30d' | '365d',
        /**
         * When false, skip history aggregation and return empty history arrays.
         */
        includeHistory?: boolean,
    }): CancelablePromise<Dashboard> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/dashboard',
            query: {
                'project': project,
                'instance': instance,
                'period': period,
                'include_history': includeHistory,
            },
            errors: {
                401: `Authentication failed`,
            },
        });
    }
    /**
     * @returns ProjectPage Project page
     * @throws ApiError
     */
    public static listProjects({
        page,
        size = 50,
        sort,
        status,
    }: {
        page?: number,
        size?: number,
        /**
         * Allowlisted field and direction, for example project_id,asc
         */
        sort?: string,
        status?: Status,
    }): CancelablePromise<ProjectPage> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects',
            query: {
                'page': page,
                'size': size,
                'sort': sort,
                'status': status,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
            },
        });
    }
    /**
     * @returns any Project created
     * @throws ApiError
     */
    public static createProject({
        requestBody,
    }: {
        requestBody: ProjectWrite,
    }): CancelablePromise<any> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/projects',
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                409: `Resource conflict`,
            },
        });
    }
    /**
     * @returns any Project updated
     * @throws ApiError
     */
    public static updateProject({
        projectId,
        requestBody,
    }: {
        projectId: Identifier,
        requestBody: ProjectWrite,
    }): CancelablePromise<any> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/projects/{projectId}',
            path: {
                'projectId': projectId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns void
     * @throws ApiError
     */
    public static disableProject({
        projectId,
    }: {
        projectId: Identifier,
    }): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'DELETE',
            url: '/projects/{projectId}',
            path: {
                'projectId': projectId,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns void
     * @throws ApiError
     */
    public static deleteProjectPermanently({
        projectId,
    }: {
        projectId: Identifier,
    }): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'DELETE',
            url: '/projects/{projectId}/permanent',
            path: {
                'projectId': projectId,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
                409: `Resource conflict`,
            },
        });
    }
    /**
     * @returns InstancePage Instance page
     * @throws ApiError
     */
    public static listInstances({
        projectId,
        page,
        size = 50,
        sort,
        status,
    }: {
        projectId: Identifier,
        page?: number,
        size?: number,
        /**
         * Allowlisted field and direction, for example project_id,asc
         */
        sort?: string,
        status?: Status,
    }): CancelablePromise<InstancePage> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects/{projectId}/instances',
            path: {
                'projectId': projectId,
            },
            query: {
                'page': page,
                'size': size,
                'sort': sort,
                'status': status,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
            },
        });
    }
    /**
     * @returns any Instance created
     * @throws ApiError
     */
    public static createInstance({
        projectId,
        requestBody,
    }: {
        projectId: Identifier,
        requestBody: InstanceWrite,
    }): CancelablePromise<any> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/projects/{projectId}/instances',
            path: {
                'projectId': projectId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
                409: `Resource conflict`,
            },
        });
    }
    /**
     * @returns any Instance updated
     * @throws ApiError
     */
    public static updateInstance({
        projectId,
        instanceId,
        requestBody,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
        requestBody: InstanceUpdate,
    }): CancelablePromise<any> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/projects/{projectId}/instances/{instanceId}',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                409: `Resource conflict`,
            },
        });
    }
    /**
     * @returns void
     * @throws ApiError
     */
    public static disableInstance({
        projectId,
        instanceId,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
    }): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'DELETE',
            url: '/projects/{projectId}/instances/{instanceId}',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns void
     * @throws ApiError
     */
    public static deleteInstancePermanently({
        projectId,
        instanceId,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
    }): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'DELETE',
            url: '/projects/{projectId}/instances/{instanceId}/permanent',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
                409: `Resource conflict`,
            },
        });
    }
    /**
     * @returns ActionStatus Connection result
     * @throws ApiError
     */
    public static testInstance({
        projectId,
        instanceId,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
    }): CancelablePromise<ActionStatus> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/projects/{projectId}/instances/{instanceId}/test',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
            },
        });
    }
    /**
     * @returns ResourceResponse Resource latest and history
     * @throws ApiError
     */
    public static getResources({
        projectId,
        instanceId,
        period = '24h',
        maxPoints = 20000,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
        period?: '5m' | '15m' | '1h' | '24h' | '7d' | '30d' | '365d',
        maxPoints?: number,
    }): CancelablePromise<ResourceResponse> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects/{projectId}/instances/{instanceId}/resources',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            query: {
                'period': period,
                'max_points': maxPoints,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
            },
        });
    }
    /**
     * @returns DbPoolResponse Pool latest and history
     * @throws ApiError
     */
    public static getDbPools({
        projectId,
        instanceId,
        period = '24h',
        maxPoints = 20000,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
        period?: '5m' | '15m' | '1h' | '24h' | '7d' | '30d' | '365d',
        maxPoints?: number,
    }): CancelablePromise<DbPoolResponse> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects/{projectId}/instances/{instanceId}/db-pools',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            query: {
                'period': period,
                'max_points': maxPoints,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
            },
        });
    }
    /**
     * @returns CheckPage Internal check page
     * @throws ApiError
     */
    public static listInternalChecks({
        projectId,
        instanceId,
        monitoringEnabled,
        page,
        size = 50,
        sort,
        status,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
        /**
         * Filter used or unused checks.
         */
        monitoringEnabled?: boolean,
        page?: number,
        size?: number,
        /**
         * Allowlisted field and direction, for example project_id,asc
         */
        sort?: string,
        status?: Status,
    }): CancelablePromise<CheckPage> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects/{projectId}/instances/{instanceId}/internal-checks',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            query: {
                'monitoringEnabled': monitoringEnabled,
                'page': page,
                'size': size,
                'sort': sort,
                'status': status,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
            },
        });
    }
    /**
     * @returns CheckPage API check page
     * @throws ApiError
     */
    public static listApiChecks({
        page,
        size = 50,
        sort,
        status,
        project,
        instance,
        direction,
        name,
        monitoringEnabled,
    }: {
        page?: number,
        size?: number,
        /**
         * Allowlisted field and direction, for example project_id,asc
         */
        sort?: string,
        status?: Status,
        project?: Identifier,
        instance?: Identifier,
        direction?: 'INTERNAL' | 'EXTERNAL',
        name?: string,
        /**
         * Filter used or unused API checks. Omit to include both.
         */
        monitoringEnabled?: boolean,
    }): CancelablePromise<CheckPage> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/api-checks',
            query: {
                'page': page,
                'size': size,
                'sort': sort,
                'status': status,
                'project': project,
                'instance': instance,
                'direction': direction,
                'name': name,
                'monitoringEnabled': monitoringEnabled,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
            },
        });
    }
    /**
     * @returns void
     * @throws ApiError
     */
    public static updateServiceProfile({
        projectId,
        instanceId,
        checkId,
        requestBody,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
        checkId: Identifier,
        requestBody: ServiceProfileWrite,
    }): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/api-checks/{projectId}/{instanceId}/{checkId}/service',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
                'checkId': checkId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns void
     * @throws ApiError
     */
    public static updateCheckSettings({
        projectId,
        instanceId,
        checkId,
        requestBody,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
        checkId: Identifier,
        requestBody: CheckSettingsWrite,
    }): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/api-checks/{projectId}/{instanceId}/{checkId}/settings',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
                'checkId': checkId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns void
     * @throws ApiError
     */
    public static updateApiCheckUsage({
        projectId,
        instanceId,
        checkId,
        requestBody,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
        checkId: Identifier,
        requestBody: {
            enabled: boolean;
        },
    }): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/api-checks/{projectId}/{instanceId}/{checkId}/usage',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
                'checkId': checkId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns any Masked HTTP response for this run only, omitted from history
     * @returns ActionStatus Check accepted
     * @throws ApiError
     */
    public static runApiCheck({
        projectId,
        instanceId,
        checkId,
        preview,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
        checkId: Identifier,
        preview?: boolean,
    }): CancelablePromise<{
        checked_at: string;
        response_body: string;
        response_body_truncated: boolean;
    } | ActionStatus> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/api-checks/{projectId}/{instanceId}/{checkId}/run',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
                'checkId': checkId,
            },
            query: {
                'preview': preview,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                429: `Check already running or rate limited`,
            },
        });
    }
    /**
     * @returns NoticePage KISA security notices
     * @throws ApiError
     */
    public static listNotices({
        page,
        size = 50,
        keyword,
        start,
        end,
        sort,
        newOnly,
        ids,
    }: {
        page?: number,
        size?: number,
        keyword?: string,
        start?: string,
        end?: string,
        /**
         * Allowlisted field and direction, for example project_id,asc
         */
        sort?: string,
        newOnly?: boolean,
        ids?: Array<number>,
    }): CancelablePromise<NoticePage> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/notices',
            query: {
                'page': page,
                'size': size,
                'keyword': keyword,
                'start': start,
                'end': end,
                'sort': sort,
                'newOnly': newOnly,
                'ids': ids,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns NoticeDetail KISA security notice and original links
     * @throws ApiError
     */
    public static getNotice({
        id,
    }: {
        id: number,
    }): CancelablePromise<NoticeDetail> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/notices/{id}',
            path: {
                'id': id,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
            },
        });
    }
    /**
     * @returns CertificatePage Certificate page
     * @throws ApiError
     */
    public static listCertificates({
        instance,
        page,
        size = 50,
        sort,
        status,
        project,
    }: {
        instance?: Identifier,
        page?: number,
        size?: number,
        /**
         * Allowlisted field and direction, for example project_id,asc
         */
        sort?: string,
        status?: Status,
        project?: Identifier,
    }): CancelablePromise<CertificatePage> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/certificates',
            query: {
                'instance': instance,
                'page': page,
                'size': size,
                'sort': sort,
                'status': status,
                'project': project,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
            },
        });
    }
    /**
     * @returns any Certificate target created
     * @throws ApiError
     */
    public static createCertificate({
        requestBody,
    }: {
        requestBody: CertificateWrite,
    }): CancelablePromise<any> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/certificates',
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns any Certificate target updated
     * @throws ApiError
     */
    public static updateCertificate({
        id,
        requestBody,
    }: {
        id: number,
        requestBody: CertificateWrite,
    }): CancelablePromise<any> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/certificates/{id}',
            path: {
                'id': id,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns void
     * @throws ApiError
     */
    public static disableCertificate({
        id,
    }: {
        id: number,
    }): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'DELETE',
            url: '/certificates/{id}',
            path: {
                'id': id,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
    /**
     * @returns ActionStatus Certificate check accepted
     * @throws ApiError
     */
    public static checkCertificate({
        id,
    }: {
        id: number,
    }): CancelablePromise<ActionStatus> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/certificates/{id}/check',
            path: {
                'id': id,
            },
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
                429: `Check already running or rate limited`,
            },
        });
    }
    /**
     * @returns RuleWorkspace Incident targets and mail availability
     * @throws ApiError
     */
    public static getRuleWorkspace({
        projectId,
        kind,
        instanceId,
    }: {
        projectId: Identifier,
        kind: 'RESOURCE' | 'API' | 'SSL',
        instanceId?: string,
    }): CancelablePromise<RuleWorkspace> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects/{projectId}/incident-rules',
            path: {
                'projectId': projectId,
            },
            query: {
                'kind': kind,
                'instanceId': instanceId,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
            },
        });
    }
    /**
     * @returns RuleWorkspace Updated incident rules
     * @throws ApiError
     */
    public static saveRuleWorkspace({
        projectId,
        kind,
        requestBody,
        instanceId,
    }: {
        projectId: Identifier,
        kind: 'RESOURCE' | 'API' | 'SSL',
        requestBody: TargetRule,
        instanceId?: string,
    }): CancelablePromise<RuleWorkspace> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/projects/{projectId}/incident-rules',
            path: {
                'projectId': projectId,
            },
            query: {
                'kind': kind,
                'instanceId': instanceId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
                409: `Stale rule revision`,
            },
        });
    }
    /**
     * @returns IncidentRules Instance resource incident rules
     * @throws ApiError
     */
    public static getIncidentRules({
        projectId,
        instanceId,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
    }): CancelablePromise<IncidentRules> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects/{projectId}/instances/{instanceId}/thresholds/rules',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
            },
        });
    }
    /**
     * @returns IncidentRules Saved incident rules
     * @throws ApiError
     */
    public static saveIncidentRules({
        projectId,
        instanceId,
        requestBody,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
        requestBody: IncidentRules,
    }): CancelablePromise<IncidentRules> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/projects/{projectId}/instances/{instanceId}/thresholds/rules',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
                409: `Stale rule revision`,
            },
        });
    }
    /**
     * @returns InstanceThresholdSettings Effective instance thresholds and responsible email addresses
     * @throws ApiError
     */
    public static getInstanceThresholds({
        projectId,
        instanceId,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
    }): CancelablePromise<InstanceThresholdSettings> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects/{projectId}/instances/{instanceId}/thresholds',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
            },
        });
    }
    /**
     * @returns InstanceThresholdSettings Saved instance thresholds and responsible email addresses; does not send mail
     * @throws ApiError
     */
    public static saveInstanceThresholds({
        projectId,
        instanceId,
        requestBody,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
        requestBody: InstanceThresholdWrite,
    }): CancelablePromise<InstanceThresholdSettings> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/projects/{projectId}/instances/{instanceId}/thresholds',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
            },
        });
    }
    /**
     * @returns InstanceThresholdCertificate Available enabled certificate targets for this instance
     * @throws ApiError
     */
    public static getInstanceThresholdCertificates({
        projectId,
        instanceId,
    }: {
        projectId: Identifier,
        instanceId: Identifier,
    }): CancelablePromise<Array<InstanceThresholdCertificate>> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/projects/{projectId}/instances/{instanceId}/thresholds/certificates',
            path: {
                'projectId': projectId,
                'instanceId': instanceId,
            },
            errors: {
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
                404: `Resource not found`,
            },
        });
    }
    /**
     * @returns Threshold Thresholds
     * @throws ApiError
     */
    public static listThresholds(): CancelablePromise<Array<Threshold>> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/settings/thresholds',
            errors: {
                401: `Authentication failed`,
            },
        });
    }
    /**
     * @returns Threshold Updated thresholds
     * @throws ApiError
     */
    public static updateThresholds({
        requestBody,
    }: {
        requestBody: Array<Threshold>,
    }): CancelablePromise<Array<Threshold>> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/settings/thresholds',
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Invalid request`,
                401: `Authentication failed`,
                403: `CSRF token missing or access denied`,
            },
        });
    }
}

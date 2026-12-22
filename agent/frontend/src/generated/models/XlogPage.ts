/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
export type XlogPage = {
    /**
     * Server time-window lower bound in epoch milliseconds, used to expire cached chart items.
     */
    window_start?: number;
    enabled_projects: number;
    eligible_instances: number;
    connected_instances: number;
    summary: {
        count: number;
        errors: number;
        average_ms: number | null;
        p95_ms: number | null;
    };
    items: Array<{
        id: number;
        project_id: string;
        instance_id: string;
        project_name: string;
        instance_name: string;
        received_at: string;
        payload: {
            started_at: number;
            duration_ms: number;
            method: string;
            path: string;
            /**
             * Remote address resolved by the target WAS; absent for older Collectors. Forwarded headers are not read directly.
             */
            client_ip?: string;
            status: number;
        };
    }>;
};


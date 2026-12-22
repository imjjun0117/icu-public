/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
export type XlogRequest = {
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
};


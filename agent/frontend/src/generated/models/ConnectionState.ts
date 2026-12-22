/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
export type ConnectionState = {
    state: string;
    /**
     * Whether the instance may initiate and restore its Collector connection.
     */
    connection_enabled: boolean;
    xlog_enabled?: boolean;
    reason?: string;
    dropped?: number;
    last_received_at?: string;
};


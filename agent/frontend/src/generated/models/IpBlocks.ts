/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
export type IpBlocks = {
    ips: Array<string>;
    details?: Record<string, {
        requester: string;
        reason: string;
    }>;
    available: boolean;
    applied: boolean;
};


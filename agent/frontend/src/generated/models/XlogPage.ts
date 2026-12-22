/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { XlogRequest } from './XlogRequest';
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
    /**
     * Chart only. Each point contains ID, start epoch milliseconds, duration milliseconds and HTTP status in order. Items is empty.
     */
    points?: Array<Array<number>>;
    items: Array<XlogRequest>;
};


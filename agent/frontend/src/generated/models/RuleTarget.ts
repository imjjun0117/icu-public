/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { TargetRule } from './TargetRule';
export type RuleTarget = (TargetRule & {
    name: string;
    available: boolean;
    interval_seconds?: number | null;
    checked_at?: string | null;
    duration_ms?: number | null;
    status?: string | null;
    days_remaining?: number | null;
    not_after?: string | null;
    port?: number;
    sni_hostname?: string;
});


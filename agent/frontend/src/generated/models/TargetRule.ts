/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { RuleMail } from './RuleMail';
export type TargetRule = {
    id: string;
    revision: number;
    enabled: boolean;
    failures?: number | null;
    expiryDays?: number | null;
    latencyMs?: number | null;
    slowCount?: number | null;
    mail: Array<RuleMail>;
};


/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { RuleMail } from './RuleMail';
export type IncidentRule = {
    metric: IncidentRule.metric;
    enabled: boolean;
    percent: number | null;
    minutes: number;
    mail?: Array<RuleMail>;
};
export namespace IncidentRule {
    export enum metric {
        SYSTEM_CPU = 'SYSTEM_CPU',
        PHYSICAL_MEMORY = 'PHYSICAL_MEMORY',
        JVM_HEAP = 'JVM_HEAP',
        DISK = 'DISK',
        DB_POOL = 'DB_POOL',
        COLLECTION = 'COLLECTION',
    }
}


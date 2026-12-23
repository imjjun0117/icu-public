/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
export type HistoryRollup = {
    minutes: number;
    samples: number;
    stats: Record<string, {
        avg: number | null;
        min: number | null;
        max: number | null;
        max_at: string | null;
        count: number;
        sum: number | null;
    }>;
};


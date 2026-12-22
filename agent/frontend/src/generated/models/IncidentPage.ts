/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { Incident } from './Incident';
export type IncidentPage = {
    counts?: Record<string, number>;
    items: Array<Incident>;
    page: number;
    size: number;
    total: number;
};


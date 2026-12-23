/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { HttpCheckDetails } from './HttpCheckDetails';
export type ApiTestResult = {
    status: string;
    duration_ms: number;
    http: HttpCheckDetails;
    actual: string;
    valid: boolean;
    contentType: string;
};


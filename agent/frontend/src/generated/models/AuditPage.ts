/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { AuditEntry } from './AuditEntry';
import type { PageMetadata } from './PageMetadata';
export type AuditPage = (PageMetadata & {
    items: Array<AuditEntry>;
    counts?: Record<string, number>;
});


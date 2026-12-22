/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { Identifier } from './Identifier';
export type UserWrite = {
    username: string;
    /**
     * Required on creation
     */
    name?: string;
    /**
     * Required on creation
     */
    email?: string;
    role: string;
    enabled: boolean;
    projectIds: Array<Identifier>;
};


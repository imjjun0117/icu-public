/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { ApiAssertion } from './ApiAssertion';
import type { ApiPair } from './ApiPair';
export type ApiRequestConfig = {
    id: string;
    revision: number;
    name: string;
    method: string;
    url: string;
    params: Array<ApiPair>;
    headers: Array<ApiPair>;
    body: string;
    confirmed: boolean;
    auth: string;
    authKey: string;
    code: number;
    codes?: string | null;
    assertions?: Array<ApiAssertion>;
    kind: string;
    path: string;
    operator: string;
    expected: string;
    timeout: number;
    store: string;
    automatic: boolean;
    minutes: number;
    secret?: string;
    tokenRequest?: {
        url: string;
        body: string;
        signingText: string;
        authorization: string;
        path: string;
    };
};


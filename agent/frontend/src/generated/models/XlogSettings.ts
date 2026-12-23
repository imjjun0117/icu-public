/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
export type XlogSettings = {
    enabled: boolean;
    exclusions?: Array<string>;
    keep_errors?: boolean;
    readonly support?: XlogSettings.support;
    readonly project_name?: string;
    readonly instance_name?: string;
};
export namespace XlogSettings {
    export enum support {
        SUPPORTED = 'SUPPORTED',
        LEGACY = 'LEGACY',
        UNKNOWN = 'UNKNOWN',
    }
}


/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
export type SmtpSettings = {
    host: string;
    port: number;
    security: SmtpSettings.security;
    authentication: boolean;
    username: string;
    passwordConfigured: boolean;
    senderEmail: string;
    senderName: string;
    enabled: boolean;
};
export namespace SmtpSettings {
    export enum security {
        NONE = 'NONE',
        STARTTLS = 'STARTTLS',
        SSL = 'SSL',
    }
}


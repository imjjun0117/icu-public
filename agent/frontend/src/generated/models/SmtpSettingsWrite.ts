/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
export type SmtpSettingsWrite = {
    host: string;
    port: number;
    security: SmtpSettingsWrite.security;
    authentication: boolean;
    username: string;
    password?: string;
    senderEmail: string;
    senderName: string;
    enabled: boolean;
};
export namespace SmtpSettingsWrite {
    export enum security {
        NONE = 'NONE',
        STARTTLS = 'STARTTLS',
        SSL = 'SSL',
    }
}


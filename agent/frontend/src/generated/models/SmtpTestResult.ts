/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
export type SmtpTestResult = {
    state: SmtpTestResult.state;
    code: string;
    checkedAt: string;
};
export namespace SmtpTestResult {
    export enum state {
        CONNECTED = 'CONNECTED',
        SENT = 'SENT',
        FAILED = 'FAILED',
    }
}


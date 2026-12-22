/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
export type RuleMail = {
    type: RuleMail.type;
    managers: boolean;
    addresses: Array<string>;
    delay?: number | null;
};
export namespace RuleMail {
    export enum type {
        OPEN = 'OPEN',
        REMINDER = 'REMINDER',
        RECOVERY = 'RECOVERY',
        NOTICE = 'NOTICE',
    }
}


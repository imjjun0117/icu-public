/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
export type RegistrationApplication = {
    id: number;
    username: string;
    name: string;
    email: string;
    status: RegistrationApplication.status;
    createdAt: string;
    updatedAt: string;
    reviewedAt?: string | null;
    reviewedBy?: string | null;
    rejectionReason?: string | null;
};
export namespace RegistrationApplication {
    export enum status {
        PENDING = 'PENDING',
        APPROVED = 'APPROVED',
        REJECTED = 'REJECTED',
    }
}


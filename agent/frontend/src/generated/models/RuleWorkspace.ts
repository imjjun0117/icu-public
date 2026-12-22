/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { RuleTarget } from './RuleTarget';
export type RuleWorkspace = {
    managerCount: number;
    smtpEnabled: boolean;
    targets: Array<RuleTarget>;
    changes: Array<{
        id: string;
        actor: string;
        occurred_at: string;
        enabled: string;
    }>;
};


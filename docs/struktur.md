src/
├── app/
│   ├── (auth)/
│   │   ├── login/
│   │   ├── forgot-password/
│   │   ├── reset-password/
│   │   └── mfa/
│   │
│   ├── (dashboard)/
│   │   ├── dashboard/
│   │   ├── assets/
│   │   ├── maintenance/
│   │   ├── work-request/
│   │   ├── work-order/
│   │   ├── inventory/
│   │   ├── report/
│   │   ├── master-data/
│   │   └── users/
│   │
│   └── api/
│
├── lib/
│   ├── auth/
│   │   ├── config.ts
│   │   ├── session.ts
│   │   ├── password.ts
│   │   ├── login.ts
│   │   └── mfa.ts
│   │
│   ├── authorization/
│   │   ├── permissions.ts
│   │   ├── policies.ts
│   │   ├── scope.ts
│   │   ├── access-control.ts
│   │   └── approval.ts
│   │
│   ├── security/
│   │   ├── rate-limit.ts
│   │   ├── csrf.ts
│   │   └── audit.ts
│   │
│   └── prisma.ts
│
├── services/
│   ├── user.service.ts
│   ├── auth.service.ts
│   └── authorization.service.ts
│
└── types/
    ├── auth.ts
    └── permission.ts
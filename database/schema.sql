-- Amman Bankers - base schema (idempotent)
IF OBJECT_ID('dbo.Users') IS NULL
CREATE TABLE dbo.Users (
  UserId       INT IDENTITY(1,1) PRIMARY KEY,
  Username     NVARCHAR(50)  NOT NULL UNIQUE,
  PasswordHash NVARCHAR(100) NOT NULL,
  FullName     NVARCHAR(100) NOT NULL,
  Role         NVARCHAR(20)  NOT NULL DEFAULT 'Staff',
  IsActive     BIT           NOT NULL DEFAULT 1,
  LastLoginAt  DATETIME2     NULL,
  CreatedAt    DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
);

IF OBJECT_ID('dbo.Customers') IS NULL
CREATE TABLE dbo.Customers (
  CustomerId   INT IDENTITY(1,1) PRIMARY KEY,
  CustomerName NVARCHAR(100) NOT NULL,
  Mobile       NVARCHAR(15)  NULL,
  Address      NVARCHAR(250) NULL,
  IsActive     BIT           NOT NULL DEFAULT 1,
  CreatedAt    DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
);

IF OBJECT_ID('dbo.Loans') IS NULL
CREATE TABLE dbo.Loans (
  LoanId       INT IDENTITY(1,1) PRIMARY KEY,
  LoanNo       NVARCHAR(20)  NOT NULL UNIQUE,
  CustomerId   INT           NOT NULL REFERENCES dbo.Customers(CustomerId),
  Principal    DECIMAL(14,2) NOT NULL,
  InterestRate DECIMAL(5,2)  NOT NULL DEFAULT 0,
  LoanDate     DATE          NOT NULL,
  DueDate      DATE          NULL,
  Status       NVARCHAR(10)  NOT NULL DEFAULT 'Open',   -- Open / Closed
  Remarks      NVARCHAR(250) NULL,
  CreatedAt    DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
);

IF OBJECT_ID('dbo.Payments') IS NULL
CREATE TABLE dbo.Payments (
  PaymentId    INT IDENTITY(1,1) PRIMARY KEY,
  LoanId       INT           NOT NULL REFERENCES dbo.Loans(LoanId),
  Amount       DECIMAL(14,2) NOT NULL,
  PaidOn       DATETIME2     NOT NULL DEFAULT SYSDATETIME(),
  Mode         NVARCHAR(20)  NULL,
  CreatedAt    DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
);

IF OBJECT_ID('dbo.UserMenuAccess') IS NULL
CREATE TABLE dbo.UserMenuAccess (
  UserId    INT          NOT NULL REFERENCES dbo.Users(UserId),
  MenuKey   NVARCHAR(50) NOT NULL,
  CanView   BIT NOT NULL DEFAULT 0,
  CanAdd    BIT NOT NULL DEFAULT 0,
  CanEdit   BIT NOT NULL DEFAULT 0,
  CanDelete BIT NOT NULL DEFAULT 0,
  CONSTRAINT PK_UserMenuAccess PRIMARY KEY (UserId, MenuKey)
);

IF OBJECT_ID('dbo.Company') IS NULL
CREATE TABLE dbo.Company (
  CompanyId   INT IDENTITY(1,1) PRIMARY KEY,
  CompanyName NVARCHAR(150) NOT NULL,
  Tagline     NVARCHAR(150) NULL,
  Address     NVARCHAR(300) NULL,
  City        NVARCHAR(80)  NULL,
  State       NVARCHAR(80)  NULL,
  Pincode     NVARCHAR(10)  NULL,
  Phone       NVARCHAR(20)  NULL,
  Mobile      NVARCHAR(20)  NULL,
  Email       NVARCHAR(120) NULL,
  Website     NVARCHAR(120) NULL,
  GSTIN       NVARCHAR(20)  NULL,
  LicenseNo   NVARCHAR(50)  NULL,
  Logo        NVARCHAR(MAX) NULL,
  UpdatedAt   DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
);

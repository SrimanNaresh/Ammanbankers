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

-- Customers: KYC and contact fields (added on top of the base table)
IF COL_LENGTH('dbo.Customers', 'CustomerCode') IS NULL
  ALTER TABLE dbo.Customers ADD CustomerCode AS ('C' + RIGHT('00000' + CAST(CustomerId AS VARCHAR(10)), 5)) PERSISTED;
IF COL_LENGTH('dbo.Customers', 'RelationType') IS NULL ALTER TABLE dbo.Customers ADD RelationType NVARCHAR(5) NULL;
IF COL_LENGTH('dbo.Customers', 'RelationName') IS NULL ALTER TABLE dbo.Customers ADD RelationName NVARCHAR(100) NULL;
IF COL_LENGTH('dbo.Customers', 'Gender') IS NULL ALTER TABLE dbo.Customers ADD Gender NVARCHAR(10) NULL;
IF COL_LENGTH('dbo.Customers', 'DateOfBirth') IS NULL ALTER TABLE dbo.Customers ADD DateOfBirth DATE NULL;
IF COL_LENGTH('dbo.Customers', 'AltMobile') IS NULL ALTER TABLE dbo.Customers ADD AltMobile NVARCHAR(15) NULL;
IF COL_LENGTH('dbo.Customers', 'Email') IS NULL ALTER TABLE dbo.Customers ADD Email NVARCHAR(120) NULL;
IF COL_LENGTH('dbo.Customers', 'City') IS NULL ALTER TABLE dbo.Customers ADD City NVARCHAR(80) NULL;
IF COL_LENGTH('dbo.Customers', 'Pincode') IS NULL ALTER TABLE dbo.Customers ADD Pincode NVARCHAR(10) NULL;
IF COL_LENGTH('dbo.Customers', 'IdProofType') IS NULL ALTER TABLE dbo.Customers ADD IdProofType NVARCHAR(30) NULL;
IF COL_LENGTH('dbo.Customers', 'IdProofNo') IS NULL ALTER TABLE dbo.Customers ADD IdProofNo NVARCHAR(30) NULL;
IF COL_LENGTH('dbo.Customers', 'NomineeName') IS NULL ALTER TABLE dbo.Customers ADD NomineeName NVARCHAR(100) NULL;
IF COL_LENGTH('dbo.Customers', 'NomineeRelation') IS NULL ALTER TABLE dbo.Customers ADD NomineeRelation NVARCHAR(30) NULL;
IF COL_LENGTH('dbo.Customers', 'Photo') IS NULL ALTER TABLE dbo.Customers ADD Photo NVARCHAR(MAX) NULL;
IF COL_LENGTH('dbo.Customers', 'Remarks') IS NULL ALTER TABLE dbo.Customers ADD Remarks NVARCHAR(250) NULL;
IF COL_LENGTH('dbo.Customers', 'CreatedBy') IS NULL ALTER TABLE dbo.Customers ADD CreatedBy INT NULL;
IF COL_LENGTH('dbo.Customers', 'UpdatedAt') IS NULL ALTER TABLE dbo.Customers ADD UpdatedAt DATETIME2 NULL;
IF COL_LENGTH('dbo.Customers', 'Occupation') IS NULL ALTER TABLE dbo.Customers ADD Occupation NVARCHAR(60) NULL;
IF COL_LENGTH('dbo.Customers', 'AnnualIncome') IS NULL ALTER TABLE dbo.Customers ADD AnnualIncome DECIMAL(14,2) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Customers_Mobile')
  CREATE INDEX IX_Customers_Mobile ON dbo.Customers (Mobile);

-- Jewel loans: pledge details from the pledge receipt (Form F)
-- GrossWeight = grams incl. deduction, ItemCount = urupadi, ApproxValue = approx value of articles, RedeemMonths = agreed redemption period
IF COL_LENGTH('dbo.Loans', 'GrossWeight') IS NULL ALTER TABLE dbo.Loans ADD GrossWeight DECIMAL(10,3) NULL;
IF COL_LENGTH('dbo.Loans', 'ItemCount') IS NULL ALTER TABLE dbo.Loans ADD ItemCount INT NULL;
IF COL_LENGTH('dbo.Loans', 'ApproxValue') IS NULL ALTER TABLE dbo.Loans ADD ApproxValue DECIMAL(14,2) NULL;
IF COL_LENGTH('dbo.Loans', 'RedeemMonths') IS NULL ALTER TABLE dbo.Loans ADD RedeemMonths INT NULL;
IF COL_LENGTH('dbo.Loans', 'CreatedBy') IS NULL ALTER TABLE dbo.Loans ADD CreatedBy INT NULL;
-- TotalGrossWt = gross weight of all the articles before deduction (GrossWeight above is the net weight)
IF COL_LENGTH('dbo.Loans', 'TotalGrossWt') IS NULL ALTER TABLE dbo.Loans ADD TotalGrossWt DECIMAL(10,3) NULL;
-- StoneWt = weight of the stones in the articles
IF COL_LENGTH('dbo.Loans', 'StoneWt') IS NULL ALTER TABLE dbo.Loans ADD StoneWt DECIMAL(10,3) NULL;

IF OBJECT_ID('dbo.LoanItems') IS NULL
CREATE TABLE dbo.LoanItems (
  LoanItemId  INT IDENTITY(1,1) PRIMARY KEY,
  LoanId      INT           NOT NULL REFERENCES dbo.Loans(LoanId),
  SortOrder   INT           NOT NULL,
  Description NVARCHAR(150) NOT NULL,
  Qty         INT           NOT NULL DEFAULT 1
);
-- Weight (grams, incl. deduction) of each pledged article
IF COL_LENGTH('dbo.LoanItems', 'Weight') IS NULL ALTER TABLE dbo.LoanItems ADD Weight DECIMAL(10,3) NULL;
-- Photo of each pledged article (JPG/PNG bytes) and its type ('jpg' / 'png')
IF COL_LENGTH('dbo.LoanItems', 'Photo') IS NULL ALTER TABLE dbo.LoanItems ADD Photo VARBINARY(MAX) NULL;
IF COL_LENGTH('dbo.LoanItems', 'PhotoType') IS NULL ALTER TABLE dbo.LoanItems ADD PhotoType VARCHAR(10) NULL;
-- Type of each pledged article (Gold, Silver, ...)
IF COL_LENGTH('dbo.LoanItems', 'MetalType') IS NULL ALTER TABLE dbo.LoanItems ADD MetalType NVARCHAR(30) NULL;
-- Gross weight of each pledged article (before deduction); Weight above is the net weight
IF COL_LENGTH('dbo.LoanItems', 'GrossWt') IS NULL ALTER TABLE dbo.LoanItems ADD GrossWt DECIMAL(10,3) NULL;
-- Stone weight of each pledged article; its net weight = Weight - StoneWt (Loans.StoneWt is the total of these)
IF COL_LENGTH('dbo.LoanItems', 'StoneWt') IS NULL ALTER TABLE dbo.LoanItems ADD StoneWt DECIMAL(10,3) NULL;


-- Interest Collection: each collection is a Payments row with Kind = 'Interest' and the period it covers
IF COL_LENGTH('dbo.Payments', 'Kind') IS NULL ALTER TABLE dbo.Payments ADD Kind NVARCHAR(20) NULL;
IF COL_LENGTH('dbo.Payments', 'InterestRate') IS NULL ALTER TABLE dbo.Payments ADD InterestRate DECIMAL(5,2) NULL;
IF COL_LENGTH('dbo.Payments', 'FromDate') IS NULL ALTER TABLE dbo.Payments ADD FromDate DATE NULL;
IF COL_LENGTH('dbo.Payments', 'ToDate') IS NULL ALTER TABLE dbo.Payments ADD ToDate DATE NULL;
IF COL_LENGTH('dbo.Payments', 'Days') IS NULL ALTER TABLE dbo.Payments ADD Days INT NULL;
IF COL_LENGTH('dbo.Payments', 'InterestDue') IS NULL ALTER TABLE dbo.Payments ADD InterestDue DECIMAL(14,2) NULL;
IF COL_LENGTH('dbo.Payments', 'ReceiptNo') IS NULL ALTER TABLE dbo.Payments ADD ReceiptNo NVARCHAR(20) NULL;
IF COL_LENGTH('dbo.Payments', 'Remarks') IS NULL ALTER TABLE dbo.Payments ADD Remarks NVARCHAR(250) NULL;
IF COL_LENGTH('dbo.Payments', 'CreatedBy') IS NULL ALTER TABLE dbo.Payments ADD CreatedBy INT NULL;

-- Configuration -> Interest Rates: % per month for a metal type (NULL = all types) and a loan amount range
IF OBJECT_ID('dbo.InterestRates') IS NULL
CREATE TABLE dbo.InterestRates (
  RateId       INT IDENTITY(1,1) PRIMARY KEY,
  MetalType    NVARCHAR(30)  NULL,
  MinAmount    DECIMAL(14,2) NOT NULL DEFAULT 0,
  MaxAmount    DECIMAL(14,2) NULL,
  RatePerMonth DECIMAL(5,2)  NOT NULL,
  Remarks      NVARCHAR(150) NULL,
  IsActive     BIT           NOT NULL DEFAULT 1,
  CreatedAt    DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
);
IF COL_LENGTH('dbo.InterestRates', 'RatePerGram') IS NULL ALTER TABLE dbo.InterestRates ADD RatePerGram DECIMAL(12,2) NULL;

-- Configuration -> Loan No Settings: one loan number series per financial year (1 April - 31 March)
IF OBJECT_ID('dbo.LoanNoSeries') IS NULL
CREATE TABLE dbo.LoanNoSeries (
  SeriesId   INT IDENTITY(1,1) PRIMARY KEY,
  FinYear    NVARCHAR(7)  NOT NULL UNIQUE,         -- e.g. 2026-27
  Prefix     NVARCHAR(10) NULL,
  Suffix     NVARCHAR(10) NULL,
  StartNo    INT          NOT NULL DEFAULT 1,
  Digits     TINYINT      NOT NULL DEFAULT 0,      -- 0 = no leading zeros
  YearFormat NVARCHAR(5)  NOT NULL DEFAULT 'none', -- none | full (2026-27) | short (26-27)
  IsActive   BIT          NOT NULL DEFAULT 1,
  CreatedAt  DATETIME2    NOT NULL DEFAULT SYSUTCDATETIME()
);
IF COL_LENGTH('dbo.LoanNoSeries', 'StartDate') IS NULL ALTER TABLE dbo.LoanNoSeries ADD StartDate DATE NULL, EndDate DATE NULL;
IF COL_LENGTH('dbo.Loans', 'FinYear') IS NULL ALTER TABLE dbo.Loans ADD FinYear NVARCHAR(7) NULL;
IF COL_LENGTH('dbo.Loans', 'LoanSeq') IS NULL ALTER TABLE dbo.Loans ADD LoanSeq INT NULL;

-- Loans -> Loan Renewal: the old loan is closed as 'Renewed' and points to the new one, which points back
IF COL_LENGTH('dbo.Loans', 'RenewedFromId') IS NULL ALTER TABLE dbo.Loans ADD RenewedFromId INT NULL;
IF COL_LENGTH('dbo.Loans', 'RenewedToId') IS NULL ALTER TABLE dbo.Loans ADD RenewedToId INT NULL;
IF COL_LENGTH('dbo.Loans', 'ClosedOn') IS NULL ALTER TABLE dbo.Loans ADD ClosedOn DATE NULL;

-- Configuration -> Notification: notices shown under the bell from the reminder date (or start date) to the end date
IF OBJECT_ID('dbo.Notifications', 'U') IS NULL
CREATE TABLE dbo.Notifications (
  NotificationId INT IDENTITY(1,1) PRIMARY KEY,
  Type           NVARCHAR(30)  NOT NULL,
  Title          NVARCHAR(150) NOT NULL,
  Message        NVARCHAR(1000) NULL,
  StartDate      DATE NOT NULL,
  EndDate        DATE NOT NULL,
  ReminderDate   DATE NULL,
  IsActive       BIT NOT NULL DEFAULT 1,
  CreatedBy      INT NULL,
  CreatedAt      DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);
-- the types of notification (Configuration -> Notification -> Type: add / edit / delete)
IF OBJECT_ID('dbo.NotificationTypes', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.NotificationTypes (
    TypeId    INT IDENTITY(1,1) PRIMARY KEY,
    Name      NVARCHAR(30) NOT NULL UNIQUE,
    SortOrder INT NOT NULL DEFAULT 0
  );
  INSERT INTO dbo.NotificationTypes (Name, SortOrder) VALUES (N'General', 1), (N'Loan due', 2), (N'Interest due', 3), (N'Holiday', 4),
    (N'Gold rate', 5), (N'Offer', 6), (N'Meeting', 7), (N'Other', 8);
END

-- Configuration -> Notes: a list of notes, each one only a description
IF OBJECT_ID('dbo.Notes', 'U') IS NULL
CREATE TABLE dbo.Notes (
  NoteId      INT IDENTITY(1,1) PRIMARY KEY,
  Description NVARCHAR(1000) NOT NULL,
  CreatedBy   INT NULL,
  CreatedAt   DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);

-- Company Master -> WhatsApp: number used to send messages to customers, and whose number it is (Shop / Owner)
IF COL_LENGTH('dbo.Company', 'WhatsAppNo') IS NULL ALTER TABLE dbo.Company ADD WhatsAppNo NVARCHAR(20) NULL;
IF COL_LENGTH('dbo.Company', 'WhatsAppOwner') IS NULL ALTER TABLE dbo.Company ADD WhatsAppOwner NVARCHAR(10) NULL;

-- WhatsApp notifications: what the 11 AM job sent (one row per notification per day)
IF OBJECT_ID('dbo.NotificationLog', 'U') IS NULL
CREATE TABLE dbo.NotificationLog (
  LogId          INT IDENTITY(1,1) PRIMARY KEY,
  NotificationId INT NOT NULL,
  SentOn         DATE NOT NULL,
  SentTo         NVARCHAR(20) NULL,
  Status         NVARCHAR(20) NOT NULL,
  Error          NVARCHAR(300) NULL,
  CreatedAt      DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UQ_NotificationLog UNIQUE (NotificationId, SentOn)
);

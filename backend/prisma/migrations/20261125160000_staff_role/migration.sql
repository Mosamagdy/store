-- Add STAFF to Role enum (no column drops; existing ADMIN/CUSTOMER rows unchanged).
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'STAFF';
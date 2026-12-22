import { z } from "zod";

export const emailSchema = z.string().trim().email("Enter a valid email address.");
export const phoneSchema = z.string().trim().regex(/^\+?234\d{10}$/, "Enter a valid Nigerian phone number.");
export const instructionsSchema = z.string().trim().max(300, "Keep instructions under 300 characters.");

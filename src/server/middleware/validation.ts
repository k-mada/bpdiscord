import { body, param, query, ValidationChain } from 'express-validator';
import { FILM_SLUG_PATTERN } from '../../shared/utilities';

export const validateUser: ValidationChain[] = [
  body('name')
    .trim()
    .isLength({ min: 1, max: 100 })
    .withMessage('Name must be between 1 and 100 characters')
    .escape(),
  body('email')
    .isEmail()
    .normalizeEmail()
    .withMessage('Must be a valid email address'),
];

export const validateUserUpdate: ValidationChain[] = [
  body('name')
    .optional()
    .trim()
    .isLength({ min: 1, max: 100 })
    .withMessage('Name must be between 1 and 100 characters')
    .escape(),
  body('email')
    .optional()
    .isEmail()
    .normalizeEmail()
    .withMessage('Must be a valid email address'),
];

export const validateUserId: ValidationChain[] = [
  param('id')
    .isUUID()
    .withMessage('Invalid user ID format')
];

export const validateUUIDParam: ValidationChain[] = [
  param('id')
    .isUUID()
    .withMessage('Invalid ID format — expected a UUID')
];

// Permissive on case — the controller lowercases via normalizeLbusername
// before matching the stored (lowercase) profile key.
export const validateLbusernameParam: ValidationChain[] = [
  param('lbusername')
    .matches(/^[A-Za-z0-9_-]{2,15}$/)
    .withMessage('Invalid lbusername format'),
];

// No .toInt(): it would mutate req.params to a number while Express still
// types it string, and a type lie is worse than parsing in the controller.
export const validateIntParam = (name: string): ValidationChain[] => [
  param(name)
    .isInt({ min: 1, max: Number.MAX_SAFE_INTEGER })
    .withMessage(`Invalid ${name} — expected a positive integer`)
];

// Deliberately permissive — a stricter charset would 400 on legitimate
// Letterboxd slugs, and a real miss is better served by the 404.
export { FILM_SLUG_PATTERN };

const filmSlugParam = param('filmSlug')
  .matches(FILM_SLUG_PATTERN)
  .withMessage('Invalid film slug format');

/** The film slug alone, for routes that take no query options. */
export const validateFilmSlugParam: ValidationChain[] = [filmSlugParam];

export const validateFilmSlug: ValidationChain[] = [
  filmSlugParam,
  query('includeNonDiscord')
    .optional()
    .isIn(['true', 'false'])
    .withMessage('includeNonDiscord must be "true" or "false"'),
];

export const validateAuth: ValidationChain[] = [
  body('email')
    .isEmail()
    .normalizeEmail()
    .withMessage('Must be a valid email address'),
  body('password')
    .isLength({ min: 6 })
    .withMessage('Password must be at least 6 characters long'),
];

export const validateSignup: ValidationChain[] = [
  ...validateUser,
  body('password')
    .isLength({ min: 6 })
    .withMessage('Password must be at least 6 characters long'),
];
import type { ErrorCode } from '@shared/contract';
export class AppError extends Error {
  constructor(public code: ErrorCode, message: string, public fieldErrors?: Record<string, string[]>) { super(message); }
}
export const notFound = (what = 'Élément') => new AppError('NOT_FOUND', `${what} introuvable.`);
export const conflict = () => new AppError('CONFLICT', "Cet élément a été modifié entre-temps. Rechargez puis réessayez.");
export const inTrash = (msg = "L'élément ou son parent est dans la corbeille.") => new AppError('IN_TRASH', msg);

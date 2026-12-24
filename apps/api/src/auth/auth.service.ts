import {
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { APP_CONFIG, AppConfig } from '../config';
import { FixedWindowLimiter } from '../common/rate-limit';
import { Account, Role, STORE, Store } from '../store/types';
import { hashPassword, newToken, sameSecret, tokenHash, verifyPassword } from './passwords';

/** Wrong passwords in a row before one account is locked. */
export const MAX_FAILED_SIGN_INS = 10;
export const LOCK_MINUTES = 15;
/**
 * Failed sign-ins allowed from one address every 15 minutes, across all accounts.
 * High on purpose: it only slows a bot trying many emails, and a correct password or an
 * existing sign-in is never blocked by it.
 */
export const MAX_FAILED_PER_ADDRESS = 50;
const INVITE_DAYS = 7;

/** Who is calling the console API. */
export interface Principal {
  /** Null for the server key and for an open console with no ADMIN_TOKEN. */
  accountId: string | null;
  email: string;
  name: string;
  role: Role;
  /** Hash of the session token, so sign-out can end just this session. */
  sessionHash: string | null;
}

/** What the console may show about an account: never the hashes. */
export interface PublicAccount {
  id: string;
  email: string;
  name: string;
  role: Role;
  status: 'active' | 'invited' | 'locked';
  lockedUntil: Date | null;
  inviteExpiresAt: Date | null;
  lastSignInAt: Date | null;
  createdAt: Date;
}

export function toPublic(account: Account, now = new Date()): PublicAccount {
  const locked = !!account.lockedUntil && account.lockedUntil > now;
  return {
    id: account.id,
    email: account.email,
    name: account.name,
    role: account.role,
    status: locked ? 'locked' : account.passwordHash ? 'active' : 'invited',
    lockedUntil: locked ? account.lockedUntil : null,
    inviteExpiresAt: account.inviteTokenHash ? account.inviteExpiresAt : null,
    lastSignInAt: account.lastSignInAt,
    createdAt: account.createdAt,
  };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const ROLES: readonly Role[] = ['owner', 'editor', 'viewer'];

@Injectable()
export class AuthService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AuthService.name);
  /** Counts failed sign-ins and unknown tokens per address. */
  readonly failedByAddress = new FixedWindowLimiter(MAX_FAILED_PER_ADDRESS, LOCK_MINUTES * 60_000);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(STORE) private readonly store: Store,
  ) {}

  /** No ADMIN_TOKEN: the console needs no sign-in (fine on your own machine only). */
  get open(): boolean {
    return !this.config.adminToken;
  }

  private get botId() {
    return this.config.bot.id;
  }

  /** The public demo's shared account: its sign-in is published, so nobody may lock or change it. */
  private isDemoAccount(email: string): boolean {
    return !!this.config.demo.viewer && this.config.demo.viewer.email === email;
  }

  /** Makes the owner account on first start, with ADMIN_TOKEN as its password. */
  async onApplicationBootstrap(): Promise<void> {
    if (this.open) return;
    const accounts = await this.store.listAccounts(this.botId);
    if (accounts.length > 0) return;
    await this.store.createAccount({
      id: randomUUID(),
      botId: this.botId,
      email: this.config.auth.ownerEmail,
      name: 'Owner',
      role: 'owner',
      passwordHash: await hashPassword(this.config.adminToken!),
      failedSignIns: 0,
      lockedUntil: null,
      inviteTokenHash: null,
      inviteExpiresAt: null,
      createdAt: new Date(),
      lastSignInAt: null,
    });
    this.logger.log(`Owner account ${this.config.auth.ownerEmail} created; its first password is ADMIN_TOKEN`);
  }

  /** Reads the Bearer token. Returns null when it is missing or not valid. */
  async authenticate(authorization: string | undefined): Promise<Principal | null> {
    if (this.open) return { accountId: null, email: '', name: 'Owner', role: 'owner', sessionHash: null };
    const token = authorization?.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
    if (!token) return null;
    if (sameSecret(token, this.config.adminToken!)) {
      return { accountId: null, email: '', name: 'Server key', role: 'owner', sessionHash: null };
    }
    const hash = tokenHash(token);
    const session = await this.store.getSession(hash);
    if (!session || session.botId !== this.botId) return null;
    const account = await this.store.getAccount(this.botId, session.accountId);
    if (!account || !account.passwordHash) return null;
    return { accountId: account.id, email: account.email, name: account.name, role: account.role, sessionHash: hash };
  }

  async signIn(emailInput: unknown, passwordInput: unknown, address: string) {
    const email = typeof emailInput === 'string' ? emailInput.trim().toLowerCase() : '';
    const password = typeof passwordInput === 'string' ? passwordInput : '';
    if (!email || !password) throw new UnauthorizedException('Enter your email and password.');

    const wait = this.failedByAddress.waitFor(address);
    const account = await this.store.getAccountByEmail(this.botId, email);
    const now = new Date();

    if (account?.lockedUntil && account.lockedUntil > now) throw this.locked(account.lockedUntil);

    const right =
      !!account &&
      ((await verifyPassword(password, account.passwordHash)) ||
        // The owner can always sign in with ADMIN_TOKEN, so a forgotten password never locks them out.
        (account.role === 'owner' && sameSecret(password, this.config.adminToken ?? '\0')));

    if (!right) {
      if (wait > 0) {
        throw new HttpException(
          { statusCode: 429, message: `Too many wrong sign-ins from this network. Try again in ${Math.ceil(wait / 60)} minutes.` },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      this.failedByAddress.hit(address);
      if (!account) throw this.wrong(null);
      if (this.isDemoAccount(account.email)) throw this.wrong(null);
      const failed = account.failedSignIns + 1;
      if (failed >= MAX_FAILED_SIGN_INS) {
        const until = new Date(now.getTime() + LOCK_MINUTES * 60_000);
        await this.store.updateAccount(this.botId, account.id, { failedSignIns: 0, lockedUntil: until });
        throw this.locked(until);
      }
      await this.store.updateAccount(this.botId, account.id, { failedSignIns: failed });
      throw this.wrong(MAX_FAILED_SIGN_INS - failed);
    }

    await this.store.updateAccount(this.botId, account.id, { failedSignIns: 0, lockedUntil: null, lastSignInAt: now });
    return this.startSession({ ...account, lastSignInAt: now });
  }

  async signOut(principal: Principal): Promise<void> {
    if (principal.sessionHash) await this.store.deleteSession(principal.sessionHash);
  }

  /** The invite or reset link: who it is for, or 404 when it expired or was used. */
  async inviteFor(token: string): Promise<Account> {
    const account = await this.store.getAccountByInvite(this.botId, tokenHash(token));
    if (!account || !account.inviteExpiresAt || account.inviteExpiresAt <= new Date()) {
      throw new NotFoundException('This link has expired or was already used. Ask the owner for a new one.');
    }
    return account;
  }

  async acceptInvite(token: string, password: string) {
    const account = await this.inviteFor(token);
    const now = new Date();
    const patch = {
      passwordHash: await hashPassword(password),
      inviteTokenHash: null,
      inviteExpiresAt: null,
      failedSignIns: 0,
      lockedUntil: null,
      lastSignInAt: now,
    };
    await this.store.updateAccount(this.botId, account.id, patch);
    await this.store.deleteSessionsFor(account.id);
    return this.startSession({ ...account, ...patch });
  }

  async changePassword(principal: Principal, current: string, next: string): Promise<void> {
    if (!principal.accountId) throw new ConflictException('Sign in with your email to change your password.');
    const account = await this.store.getAccount(this.botId, principal.accountId);
    if (account && this.isDemoAccount(account.email)) {
      throw new ConflictException("The demo account's password can't be changed.");
    }
    if (!account || !(await verifyPassword(current, account.passwordHash))) {
      throw new UnauthorizedException({ statusCode: 401, message: 'Your current password is not right.', field: 'current' });
    }
    await this.store.updateAccount(this.botId, account.id, { passwordHash: await hashPassword(next) });
  }

  // Team management (owner only; the controller checks the role).

  async invite(input: { email?: unknown; name?: unknown; role?: unknown }) {
    const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
    const name = typeof input.name === 'string' ? input.name.trim().slice(0, 80) : '';
    const role = input.role as Role;
    const fields: Record<string, string> = {};
    if (!EMAIL.test(email)) fields.email = 'Enter an email address, like name@example.com.';
    if (!ROLES.includes(role)) fields.role = 'Choose a role.';
    if (Object.keys(fields).length) throw this.fieldErrors(fields);
    if (await this.store.getAccountByEmail(this.botId, email)) {
      throw this.fieldErrors({ email: `${email} is already on the team.` }, HttpStatus.CONFLICT);
    }
    const token = newToken();
    const account = await this.store.createAccount({
      id: randomUUID(),
      botId: this.botId,
      email,
      name: name || email.split('@')[0],
      role,
      passwordHash: null,
      failedSignIns: 0,
      lockedUntil: null,
      inviteTokenHash: tokenHash(token),
      inviteExpiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
      createdAt: new Date(),
      lastSignInAt: null,
    });
    return { account: toPublic(account), inviteToken: token };
  }

  async listTeam(): Promise<PublicAccount[]> {
    return (await this.store.listAccounts(this.botId)).map((a) => toPublic(a));
  }

  async setRole(principal: Principal, id: string, role: unknown): Promise<PublicAccount> {
    if (!ROLES.includes(role as Role)) throw this.fieldErrors({ role: 'Choose a role.' });
    const account = await this.teamMember(id);
    if (account.id === principal.accountId) throw new ConflictException("You can't change your own role.");
    if (account.role === 'owner' && role !== 'owner') await this.keepAnOwner(account.id);
    await this.store.updateAccount(this.botId, id, { role: role as Role });
    await this.store.deleteSessionsFor(id);
    return toPublic({ ...account, role: role as Role });
  }

  async unlock(id: string): Promise<PublicAccount> {
    const account = await this.teamMember(id);
    await this.store.updateAccount(this.botId, id, { failedSignIns: 0, lockedUntil: null });
    return toPublic({ ...account, failedSignIns: 0, lockedUntil: null });
  }

  /** A new one-time link to set a password. The old password stops working and the person is signed out. */
  async resetLink(principal: Principal, id: string) {
    const account = await this.teamMember(id);
    if (account.id === principal.accountId) {
      throw new ConflictException('To change your own password, use Change password instead.');
    }
    const token = newToken();
    const patch = {
      passwordHash: null,
      inviteTokenHash: tokenHash(token),
      inviteExpiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
      failedSignIns: 0,
      lockedUntil: null,
    };
    await this.store.updateAccount(this.botId, id, patch);
    await this.store.deleteSessionsFor(id);
    return { account: toPublic({ ...account, ...patch }), inviteToken: token };
  }

  async remove(principal: Principal, id: string): Promise<void> {
    const account = await this.teamMember(id);
    if (account.id === principal.accountId) throw new ConflictException("You can't remove yourself.");
    if (account.role === 'owner') await this.keepAnOwner(account.id);
    await this.store.deleteAccount(this.botId, id);
  }

  private async teamMember(id: string): Promise<Account> {
    const account = await this.store.getAccount(this.botId, id);
    if (!account) throw new NotFoundException('That person is not on the team.');
    return account;
  }

  private async keepAnOwner(leaving: string): Promise<void> {
    const owners = (await this.store.listAccounts(this.botId)).filter((a) => a.role === 'owner' && a.id !== leaving);
    if (owners.length === 0) throw new ConflictException('The team needs at least one owner.');
  }

  private async startSession(account: Account) {
    const token = newToken();
    await this.store.createSession({
      tokenHash: tokenHash(token),
      accountId: account.id,
      botId: this.botId,
      expiresAt: new Date(Date.now() + this.config.auth.sessionDays * 86_400_000),
    });
    return { token, account: toPublic(account) };
  }

  private wrong(triesLeft: number | null) {
    const tail =
      triesLeft !== null && triesLeft <= 5
        ? ` ${triesLeft} ${triesLeft === 1 ? 'try' : 'tries'} left before this account is locked for ${LOCK_MINUTES} minutes.`
        : '';
    return new UnauthorizedException({
      statusCode: 401,
      message: `That email or password is not right.${tail}`,
      triesLeft: triesLeft !== null && triesLeft <= 5 ? triesLeft : undefined,
    });
  }

  private locked(until: Date) {
    return new HttpException(
      {
        statusCode: 423,
        message: `This account is locked after ${MAX_FAILED_SIGN_INS} wrong passwords. Try again after the time shown, or ask the owner to unlock it.`,
        lockedUntil: until.toISOString(),
      },
      HttpStatus.LOCKED,
    );
  }

  fieldErrors(fields: Record<string, string>, status = HttpStatus.BAD_REQUEST) {
    return new HttpException({ statusCode: status, message: Object.values(fields), fields }, status);
  }
}

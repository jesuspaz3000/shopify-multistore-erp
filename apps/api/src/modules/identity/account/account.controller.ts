import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post, Put, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  type AccountProfile,
  type AccountSession,
  AVATAR_MAX_BYTES,
  type ChangePasswordInput,
  changePasswordSchema,
  type RevokeSessionsResult,
  type UpdateProfileData,
  updateProfileSchema,
} from '@erp/contracts';
import { z } from 'zod';
import { CurrentAuth, ReqMeta } from '../../../shared/http/current-auth.decorator.js';
import { AUTH_LIMITS } from '../../../shared/http/rate-limit.js';
import type { AuthContext, RequestMeta } from '../../../shared/http/request-context.js';
import { AccountService } from './account.service.js';

const sessionIdSchema = z.uuid();

/** Mi perfil: solo la cuenta de la sesión (no depende de la empresa). */
@ApiTags('account')
@ApiCookieAuth()
@Controller('account')
export class AccountController {
  constructor(private readonly account: AccountService) {}

  @Get()
  @ApiOperation({ summary: 'Mi perfil' })
  profile(@CurrentAuth() auth: AuthContext): Promise<AccountProfile> {
    return this.account.profile(auth.user.id);
  }

  @Patch()
  @ApiOperation({ summary: 'Editar mi nombre, teléfono y cargo' })
  update(@CurrentAuth() auth: AuthContext, @Body({ schema: updateProfileSchema }) body: UpdateProfileData, @ReqMeta() meta: RequestMeta): Promise<AccountProfile> {
    return this.account.update(auth, body, meta);
  }

  @Put('password')
  @Throttle({ default: AUTH_LIMITS.password })
  @ApiOperation({ summary: 'Cambiar (o crear) mi contraseña; cierra las demás sesiones' })
  changePassword(@CurrentAuth() auth: AuthContext, @Body({ schema: changePasswordSchema }) body: ChangePasswordInput, @ReqMeta() meta: RequestMeta): Promise<RevokeSessionsResult> {
    return this.account.changePassword(auth, body, meta);
  }

  @Put('avatar')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: AVATAR_MAX_BYTES, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @ApiOperation({ summary: 'Subir mi foto de perfil (JPG, PNG o WebP, hasta 5 MB)' })
  uploadAvatar(@CurrentAuth() auth: AuthContext, @UploadedFile() file: Express.Multer.File | undefined, @ReqMeta() meta: RequestMeta): Promise<AccountProfile> {
    return this.account.uploadAvatar(auth, file, meta);
  }

  @Delete('avatar')
  @ApiOperation({ summary: 'Quitar mi foto de perfil' })
  removeAvatar(@CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta): Promise<AccountProfile> {
    return this.account.removeAvatar(auth, meta);
  }

  @Get('avatar')
  // La URL lleva ?v=<fecha de la foto>: con otra foto cambia la URL, así que se puede guardar.
  @Header('Cache-Control', 'private, max-age=31536000, immutable')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ summary: 'Mi foto de perfil' })
  async avatar(@CurrentAuth() auth: AuthContext): Promise<StreamableFile> {
    const file = await this.account.openAvatar(auth.user.id);
    return new StreamableFile(file.stream, { type: file.mimeType, length: file.size, disposition: 'inline' });
  }

  @Get('sessions')
  @ApiOperation({ summary: 'Mis sesiones abiertas (navegador, IP y última actividad)' })
  sessions(@CurrentAuth() auth: AuthContext): Promise<AccountSession[]> {
    return this.account.sessions(auth);
  }

  @Post('sessions/revoke-others')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cerrar todas mis sesiones menos esta' })
  revokeOthers(@CurrentAuth() auth: AuthContext, @ReqMeta() meta: RequestMeta): Promise<RevokeSessionsResult> {
    return this.account.revokeOtherSessions(auth, meta);
  }

  @Delete('sessions/:sessionId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Cerrar una de mis sesiones (otro navegador o dispositivo)' })
  revokeSession(@CurrentAuth() auth: AuthContext, @Param('sessionId', { schema: sessionIdSchema }) sessionId: string, @ReqMeta() meta: RequestMeta): Promise<void> {
    return this.account.revokeSession(auth, sessionId, meta);
  }
}

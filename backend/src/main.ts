import './instrument';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { IoAdapter } from '@nestjs/platform-socket.io';
import * as compression from 'compression';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { PrismaService } from './prisma/prisma.service';
import { DEFAULT_COMPANY_PROFILE, readCompanyProfile } from './modules/platform/settings/company-profile';
import { isAiEnabled } from './shared/config/ai-enabled';
import { resolveCorsOrigins } from './shared/config/cors-origins';
import { REQUEST_ID_HEADER, RequestIdExceptionFilter, requestIdMiddleware } from './common/observability/request-id';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const isProd = process.env.NODE_ENV === 'production';

  // ── Request id ────────────────────────────────────────────────────────────
  // First, so every response (errors included) carries X-Request-Id and every
  // logged 5xx can be matched to the request the browser saw.
  app.use(requestIdMiddleware);
  app.useGlobalFilters(new RequestIdExceptionFilter(app.get(HttpAdapterHost).httpAdapter));

  // ── Security ──────────────────────────────────────────────────────────────
  app.use(helmet({
    // Allow inline scripts for Swagger UI in non-production
    contentSecurityPolicy: isProd ? undefined : false,
  }));

  // ── Compression ───────────────────────────────────────────────────────────
  app.use(compression());

  // ── Global prefix ─────────────────────────────────────────────────────────
  app.setGlobalPrefix('api');

  // ── WebSocket ─────────────────────────────────────────────────────────────
  app.useWebSocketAdapter(new IoAdapter(app));

  // ── CORS ──────────────────────────────────────────────────────────────────
  const corsOrigins = resolveCorsOrigins();
  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-View-Scope'],
    // The web app is on another origin; without this the browser hides
    // Retry-After from it and a database-outage 503 is retried too soon.
    exposedHeaders: [REQUEST_ID_HEADER, 'Retry-After'],
  });

  // ── Validation ────────────────────────────────────────────────────────────
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  // ── Swagger (disable in production) ───────────────────────────────────────
  if (!isProd) {
    const { brandName } = await readCompanyProfile(app.get(PrismaService)).catch(() => DEFAULT_COMPANY_PROFILE);
    const config = new DocumentBuilder()
      .setTitle('Apex OS API')
      .setDescription(`${brandName} Business OS — API`)
      .setVersion('1.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  // ── Env validation ────────────────────────────────────────────────────────
  const required = ['DATABASE_URL', 'JWT_SECRET'];
  const missing = required.filter((k) => !process.env[k]);
  if (missing.length) {
    console.error(`\n❌ FATAL: Missing required env vars: ${missing.join(', ')}\n`);
    process.exit(1);
  }
  if (isAiEnabled() && !process.env.OPENAI_API_KEY) {
    console.warn('⚠️  WARN: OPENAI_API_KEY not set — related features disabled');
  }

  // Attendance photo storage needs all three, and PunchPhotoStorage fails
  // closed unless it has them. Warning on CLOUDINARY_CLOUD_NAME alone was
  // misleading: setting just that name silenced this line while every punch
  // still returned 503. Names only -- never their values.
  const cloudinaryKeys = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'];
  const missingCloudinary = cloudinaryKeys.filter((k) => !process.env[k]);
  if (missingCloudinary.length) {
    if (process.env.NODE_ENV === 'development') {
      console.warn(
        `⚠️  INFO: Cloudinary is not configured — private local attendance photo storage ` +
          `is active for development. Missing: ${missingCloudinary.join(', ')}.`,
      );
    } else {
      console.warn(
        `⚠️  WARN: Attendance photo storage is not fully configured — missing ` +
          `${missingCloudinary.join(', ')}. Punch photo capture will be refused. ` +
          `Check /health -> attendancePhotoStorage.configured for the runtime answer.`,
      );
    }
  }

  // ── Start ─────────────────────────────────────────────────────────────────
  const port = process.env.PORT || 3001;
  await app.listen(port);

  const baseUrl = isProd
    ? `https://apex-os-api.onrender.com`
    : `http://localhost:${port}`;

  console.log(`\n🚀 Apex OS API  →  ${baseUrl}/api`);
  console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
  if (!isProd) {
    console.log(`📚 Swagger docs → http://localhost:${port}/api/docs`);
  }
  console.log(`❤️  Health check → ${baseUrl}/api/health\n`);
  // A rejected origin reaches the browser as an opaque "Network Error" with
  // nothing server-side to explain it. Origins are public information, not
  // configuration secrets, so listing them here costs nothing and turns the
  // next occurrence into a one-glance diagnosis.
  console.log(`\u{1F310} CORS origins (${corsOrigins.length}): ${corsOrigins.join(', ')}\n`);
}

bootstrap();

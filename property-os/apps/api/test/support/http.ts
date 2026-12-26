import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';

export const http = (app: INestApplication) =>
  request(app.getHttpServer() as App);

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

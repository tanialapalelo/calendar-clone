import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createE2eApp } from './utils/e2e-app';

// Health routes are covered in security.e2e-spec.ts. This file keeps the
// smoke check that the application boots and answers.
describe('App (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createE2eApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('boots and answers /v1/health', async () => {
    await request(app.getHttpServer()).get('/v1/health').expect(200);
  });

  it('answers unknown routes with the standard error envelope', async () => {
    const res = await request(app.getHttpServer())
      .get('/v1/does-not-exist')
      .expect(404);
    expect(res.body).toMatchObject({ statusCode: 404, error: 'Not Found' });
    expect(typeof res.body.requestId).toBe('string');
  });
});

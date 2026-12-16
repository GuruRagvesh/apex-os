import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';
import { SendWishDto } from './send-wish.dto';

// Same settings as main.ts: the written message must reach the service unchanged.
const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });
const meta: ArgumentMetadata = { type: 'body', metatype: SendWishDto };

describe('SendWishDto', () => {
  it('keeps the colour and the exact words the sender wrote', async () => {
    const body = await pipe.transform({ cardStyle: 'mint', message: 'Cake is on you today, Salman!' }, meta);
    expect(body).toMatchObject({ cardStyle: 'mint', message: 'Cake is on you today, Salman!' });
  });

  it('accepts an empty body (the server then uses the default line)', async () => {
    await expect(pipe.transform({}, meta)).resolves.toEqual({});
  });
});

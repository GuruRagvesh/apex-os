import { AxiosError, AxiosHeaders } from 'axios';
import { httpCode, httpMessage, httpStatus } from '../http-error';

// The shared API client rejects with its own Error carrying the server's fields
// (status, message); a request with no response body stays an AxiosError.
const clientError = (fields: Record<string, unknown>) => Object.assign(new Error(String(fields.message ?? '')), fields);

describe('httpStatus', () => {
  it('reads the status the shared API client puts on its error', () => {
    expect(httpStatus(clientError({ status: 403, message: 'Forbidden' }))).toBe(403);
  });

  it('reads the status of a plain AxiosError', () => {
    const e = new AxiosError('x', 'ERR', undefined, undefined, { status: 404, statusText: '', headers: {}, config: { headers: new AxiosHeaders() }, data: null });
    expect(httpStatus(e)).toBe(404);
  });

  it('is undefined for anything else', () => {
    expect(httpStatus(new Error('boom'))).toBeUndefined();
    expect(httpStatus(null)).toBeUndefined();
  });
});

describe('httpMessage', () => {
  it("returns the server's message", () => {
    expect(httpMessage(clientError({ status: 403, message: 'This request is not awaiting its approver' }))).toBe('This request is not awaiting its approver');
  });

  it('takes the first of a list of messages', () => {
    expect(httpMessage(clientError({ status: 400, message: ['reason is too short', 'other'] }))).toBe('reason is too short');
  });

  it('reads a nested message object', () => {
    expect(httpMessage(clientError({ status: 503, message: { code: 'X', message: 'Not enabled yet.' } }))).toBe('Not enabled yet.');
  });

  it('is null when there is no usable text', () => {
    expect(httpMessage(new AxiosError('Network Error'))).toBeNull();
    expect(httpMessage(undefined)).toBeNull();
  });
});

describe('httpCode', () => {
  it('reads the server code from the shared client error or an AxiosError, else null', () => {
    expect(httpCode(clientError({ status: 409, code: 'ATTENDANCE_NOT_OFFICIAL', message: 'x' }))).toBe('ATTENDANCE_NOT_OFFICIAL');
    const axios = new AxiosError('fail', 'ERR', undefined, undefined, { status: 409, statusText: '', headers: {}, config: { headers: new AxiosHeaders() }, data: { code: 'C1' } });
    expect(httpCode(axios)).toBe('C1');
    expect(httpCode(new Error('plain'))).toBeNull();
    expect(httpCode(null)).toBeNull();
  });
});

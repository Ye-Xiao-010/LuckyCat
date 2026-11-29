import 'reflect-metadata';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { UploadCleanupExceptionFilter } from './upload-cleanup-exception.filter';

describe('UploadCleanupExceptionFilter', () => {
  let tmpDir: string;
  let adapter: {
    reply: jest.Mock;
    isHeadersSent: jest.Mock;
    end: jest.Mock;
  };
  let filter: UploadCleanupExceptionFilter;
  const response = {};

  const createHost = (request: Record<string, unknown>) =>
    ({
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
      getArgByIndex: (index: number) => [request, response][index],
      getType: () => 'http',
      getClass: () => undefined,
      getHandler: () => undefined,
    }) as any;

  const makeUploadFile = (name = 'upload-temp.zip'): Express.Multer.File => {
    const filePath = path.join(tmpDir, name);
    fs.writeFileSync(filePath, 'temp upload bytes');
    return { path: filePath, originalname: name } as Express.Multer.File;
  };

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'upload-filter-'));
    adapter = {
      reply: jest.fn(),
      isHeadersSent: jest.fn().mockReturnValue(false),
      end: jest.fn(),
    };
    filter = new UploadCleanupExceptionFilter({
      httpAdapter: adapter,
    } as unknown as HttpAdapterHost);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('异常时删除 req.file.path 并按原异常状态码响应', () => {
    const file = makeUploadFile();
    const exception = new BadRequestException('只允许上传 ZIP 文件');

    filter.catch(exception, createHost({ file }));

    expect(fs.existsSync(file.path)).toBe(false);
    expect(adapter.reply).toHaveBeenCalledWith(
      response,
      exception.getResponse(),
      400,
    );
  });

  it('原样传递异常实例（不吞异常、不改变状态码）', () => {
    const file = makeUploadFile();
    const exception = new NotFoundException('文件不存在');

    filter.catch(exception, createHost({ file }));

    const [res, body, status] = adapter.reply.mock.calls[0];
    expect(res).toBe(response);
    expect(body).toBe(exception.getResponse());
    expect(status).toBe(exception.getStatus());
  });

  it('没有 req.file 时正常返回且不抛异常', () => {
    const exception = new BadRequestException('缺少文件');

    expect(() => filter.catch(exception, createHost({}))).not.toThrow();
    expect(adapter.reply).toHaveBeenCalledWith(
      response,
      exception.getResponse(),
      400,
    );
  });

  it('临时文件已被清理时再次清理不报错', () => {
    const file = makeUploadFile();
    fs.unlinkSync(file.path);
    const exception = new BadRequestException('文件已不存在');

    expect(() => filter.catch(exception, createHost({ file }))).not.toThrow();
    expect(adapter.reply).toHaveBeenCalled();
  });

  it('未知异常统一按 500 响应', () => {
    filter.catch(new Error('boom'), createHost({}));

    expect(adapter.reply.mock.calls[0][2]).toBe(500);
  });
});

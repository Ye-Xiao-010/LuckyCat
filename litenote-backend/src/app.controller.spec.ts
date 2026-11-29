import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import { AppService } from './app.service';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('root', () => {
    it('应返回与 AppService 一致的运行状态载荷', () => {
      // AppController.getHello 的声明返回类型仍是 string，但实际透传
      // AppService 的对象载荷；这里按真实运行时结构断言。
      const payload = appController.getHello() as any;

      expect(payload.message).toBe('智能记账 API');
      expect(payload.version).toBe('1.0.0');
      expect(payload.status).toBe('running');
    });

    it('features 应为非空字符串数组', () => {
      const payload = appController.getHello() as any;

      expect(Array.isArray(payload.features)).toBe(true);
      expect(payload.features.length).toBeGreaterThan(0);
      for (const feature of payload.features) {
        expect(typeof feature).toBe('string');
      }
    });

    it('timestamp 应为合法且可往返的 ISO 时间戳', () => {
      const payload = appController.getHello() as any;

      expect(typeof payload.timestamp).toBe('string');
      const parsed = new Date(payload.timestamp);
      expect(Number.isNaN(parsed.getTime())).toBe(false);
      expect(parsed.toISOString()).toBe(payload.timestamp);
    });
  });
});

import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { normalizeTextLayer } from '../models/wbtoon.models';
import { ApiClientService } from './api-client.service';

describe('ApiClientService', () => {
  let service: ApiClientService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ApiClientService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('builds storage URL with normalized API origin and encoded segments', () => {
    service.setApiOrigin('http://127.0.0.1:5301/');
    expect(service.apiOrigin()).toBe('http://127.0.0.1:5301');
    const url = service.buildStorageUrl('series/abc/ch-222/translated 0.png');
    expect(url).toBe('http://127.0.0.1:5301/api/v1/translate/storage/series/abc/ch-222/translated%200.png');
  });

  it('sends multipart form data to /api/v1/translate/pages', () => {
    const dummyFile = new File([new Uint8Array([137, 80, 78, 71])], 'page0.png', { type: 'image/png' });
    let completedStatus = '';

    service
      .translatePages({
        files: [dummyFile],
        seriesTitle: 'Crazy Demon',
        chapterNumber: 222,
        sourceLang: 'en',
        targetLang: 'tr',
        profile: 'StudioQuality',
        jobId: 'job-123',
      })
      .subscribe((res) => {
        completedStatus = res.status;
      });

    const req = httpMock.expectOne('http://localhost:5301/api/v1/translate/pages');
    expect(req.request.method).toBe('POST');
    expect(req.request.body instanceof FormData).toBe(true);
    req.flush({
      jobId: 'job-123',
      traceId: 'trace-123',
      seriesId: 'series-1',
      chapterId: 'ch-1',
      cacheHit: false,
      status: 'Completed',
      modelUsed: 'gemini-3.8-flash-tiered',
      pages: [],
    });

    expect(completedStatus).toBe('Completed');
  });

  it('normalizes both camelCase and snake_case text layer payloads', () => {
    const camel = normalizeTextLayer(
      {
        blockId: 'seg0_tb0',
        bbox: [10, 20, 100, 40],
        sourceText: 'OLD MAN,',
        translatedText: 'İHTİYAR,',
        fontSize: 28,
        textColorHex: '#111111',
      },
      0
    );
    expect(camel.blockId).toBe('seg0_tb0');
    expect(camel.translatedText).toBe('İHTİYAR,');

    const snake = normalizeTextLayer(
      {
        block_id: 'seg0_tb1',
        bbox: [1, 2, 3, 4],
        source_text: 'HELLO',
        translated_text: 'MERHABA',
        font_size: 20,
      },
      1
    );
    expect(snake.blockId).toBe('seg0_tb1');
    expect(snake.fontSize).toBe(20);
  });
});

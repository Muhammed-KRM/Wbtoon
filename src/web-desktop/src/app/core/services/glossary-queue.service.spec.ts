import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { GlossaryQueueService } from './glossary-queue.service';

describe('GlossaryQueueService', () => {
  let service: GlossaryQueueService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(GlossaryQueueService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('updates series storage target and fetches glossary terms', () => {
    service.updateSeriesStorage('series-1', 'CloudR2Minio', null).subscribe((s) => {
      expect(s.storageTarget).toBe('CloudR2Minio');
    });

    const patchReq = httpMock.expectOne('http://localhost:5301/api/v1/series/series-1/storage');
    expect(patchReq.request.method).toBe('PATCH');
    patchReq.flush({
      id: 'series-1',
      title: 'Return of Mount Hua',
      sourceLang: 'ko',
      targetLang: 'tr',
      sourceUrl: null,
      storageTarget: 'CloudR2Minio',
      storageFolderRef: null,
      chapterCount: 0,
      glossaryTermCount: 2,
      createdAt: '2026-12-01T10:00:00Z',
    });

    service.getGlossary('series-1', 'Mount').subscribe((terms) => {
      expect(terms.length).toBe(1);
      expect(terms[0].isLocked).toBe(true);
    });

    const getReq = httpMock.expectOne('http://localhost:5301/api/v1/series/series-1/glossary?search=Mount');
    expect(getReq.request.method).toBe('GET');
    getReq.flush([
      {
        id: 't-1',
        seriesId: 'series-1',
        sourceTerm: 'Mount Hua Sect',
        targetTerm: 'Hua Dağı Tarikatı',
        category: 'Sect',
        toneOrNotes: null,
        isLocked: true,
        hasEmbedding: false,
        updatedAt: '2026-12-01T10:00:00Z',
      },
    ]);
  });

  it('triggers zombie job recovery and download queue enqueue', () => {
    service.recoverZombies(60).subscribe((res) => {
      expect(res.recovered).toBe(2);
    });
    const recReq = httpMock.expectOne('http://localhost:5301/api/v1/jobs/recover-zombies?staleSeconds=60');
    expect(recReq.request.method).toBe('POST');
    recReq.flush({ recovered: 2 });
  });
});

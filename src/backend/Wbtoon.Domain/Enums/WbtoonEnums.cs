namespace Wbtoon.Domain.Enums;

public enum JobStatus
{
    Queued = 0,
    Ingesting = 1,
    Stitching = 2,
    Detecting = 3,
    Ocr = 4,
    Translating = 5,
    Inpainting = 6,
    Typesetting = 7,
    Splitting = 8,
    Completed = 9,
    Failed = 10
}

public enum StorageTargetType
{
    LocalFolder = 0,
    GoogleDrive = 1,
    CloudR2Minio = 2
}

public enum PipelineStageType
{
    Detect = 0,
    Ocr = 1,
    Inpaint = 2,
    LiveLlm = 3,
    StudioLlm = 4,
    GlossaryQcLlm = 5
}

public enum TranslationQualityProfile
{
    LiveSpeed = 0,
    StudioQuality = 1
}

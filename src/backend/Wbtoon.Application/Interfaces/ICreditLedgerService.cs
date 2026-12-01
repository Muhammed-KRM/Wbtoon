namespace Wbtoon.Application.Interfaces;

public sealed record UserQuotaDto(
    Guid UserId,
    int CreditBalance,
    long CacheSavedCredits,
    long TotalChargedCredits,
    bool IsActive);

public sealed record CreditChargeResultDto(
    bool Allowed,
    int CreditsCharged,
    int RemainingBalance,
    bool CacheSaved,
    string Reason);

public interface ICreditLedgerStore
{
    Task<int> GetOrCreateBalanceAsync(Guid userId, int defaultCredits = 1000, CancellationToken ct = default);
    Task<(bool Success, int RemainingBalance)> TryDebitAsync(Guid userId, int amount, CancellationToken ct = default);
    Task<int> AddCreditsAsync(Guid userId, int amount, CancellationToken ct = default);
}

public interface ICreditLedgerService
{
    Task<UserQuotaDto> GetQuotaAsync(Guid userId, CancellationToken ct = default);

    Task<CreditChargeResultDto> ChargeTranslationAsync(
        Guid userId,
        int pageCount,
        bool cacheHit,
        bool isBatchDiscount,
        Guid traceId,
        CancellationToken ct = default);

    Task<UserQuotaDto> GrantCreditsAsync(Guid userId, int amount, CancellationToken ct = default);
}

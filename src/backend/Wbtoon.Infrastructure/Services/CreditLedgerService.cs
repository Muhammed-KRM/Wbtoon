using System.Collections.Concurrent;
using System.Diagnostics;
using Microsoft.EntityFrameworkCore;
using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Entities;
using Wbtoon.Infrastructure.Persistence;

namespace Wbtoon.Infrastructure.Services;

public sealed class EfCreditLedgerStore(AppDbContext db) : ICreditLedgerStore
{
    public async Task<int> GetOrCreateBalanceAsync(Guid userId, int defaultCredits = 1000, CancellationToken ct = default)
    {
        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == userId, ct);
        if (user is not null)
            return user.CreditBalance;

        var created = new User
        {
            Id = userId,
            Email = $"{userId:N}@local.wbtoon",
            DisplayName = "Wbtoon Reader",
            CreditBalance = defaultCredits,
        };
        db.Users.Add(created);
        await db.SaveChangesAsync(ct);
        return created.CreditBalance;
    }

    public async Task<(bool Success, int RemainingBalance)> TryDebitAsync(Guid userId, int amount, CancellationToken ct = default)
    {
        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == userId, ct);
        if (user is null)
        {
            var bal = await GetOrCreateBalanceAsync(userId, 1000, ct);
            if (bal < amount) return (false, bal);
            user = await db.Users.FirstAsync(u => u.Id == userId, ct);
        }

        if (user.CreditBalance < amount)
            return (false, user.CreditBalance);

        user.CreditBalance -= amount;
        await db.SaveChangesAsync(ct);
        return (true, user.CreditBalance);
    }

    public async Task<int> AddCreditsAsync(Guid userId, int amount, CancellationToken ct = default)
    {
        var bal = await GetOrCreateBalanceAsync(userId, 1000, ct);
        var user = await db.Users.FirstAsync(u => u.Id == userId, ct);
        user.CreditBalance = checked(bal + Math.Max(0, amount));
        await db.SaveChangesAsync(ct);
        return user.CreditBalance;
    }
}

public sealed class CreditLedgerService(
    ICreditLedgerStore store,
    IDiagnosticTracer tracer) : ICreditLedgerService
{
    private readonly ConcurrentDictionary<Guid, SemaphoreSlim> _userLocks = new();
    private long _cacheSavedTotal;
    private long _chargedTotal;

    public async Task<UserQuotaDto> GetQuotaAsync(Guid userId, CancellationToken ct = default)
    {
        var bal = await store.GetOrCreateBalanceAsync(userId, 1000, ct);
        return new UserQuotaDto(
            userId,
            bal,
            Interlocked.Read(ref _cacheSavedTotal),
            Interlocked.Read(ref _chargedTotal),
            bal > 0);
    }

    public async Task<CreditChargeResultDto> ChargeTranslationAsync(
        Guid userId,
        int pageCount,
        bool cacheHit,
        bool isBatchDiscount,
        Guid traceId,
        CancellationToken ct = default)
    {
        var safePages = Math.Max(1, pageCount);
        var sw = Stopwatch.StartNew();
        var userLock = _userLocks.GetOrAdd(userId, _ => new SemaphoreSlim(1, 1));
        await userLock.WaitAsync(ct);

        try
        {
            var currentBal = await store.GetOrCreateBalanceAsync(userId, 1000, ct);
            if (cacheHit)
            {
                Interlocked.Add(ref _cacheSavedTotal, safePages);
                sw.Stop();
                tracer.RecordStep(new FunctionStepRecord(
                    traceId, "Wbtoon.Infrastructure", nameof(CreditLedgerService), nameof(ChargeTranslationAsync),
                    new { userId, safePages, cacheHit = true }, null, new { charged = 0, currentBal }, (int)sw.ElapsedMilliseconds));
                return new CreditChargeResultDto(true, 0, currentBal, true, "ImageHashCache hit: 0 credits charged.");
            }

            var cost = isBatchDiscount ? Math.Max(1, (safePages + 1) / 2) : safePages;
            var (ok, remaining) = await store.TryDebitAsync(userId, cost, ct);
            if (!ok)
            {
                sw.Stop();
                tracer.RecordStep(new FunctionStepRecord(
                    traceId, "Wbtoon.Infrastructure", nameof(CreditLedgerService), nameof(ChargeTranslationAsync),
                    new { userId, safePages, cost }, null, new { allowed = false, remaining }, (int)sw.ElapsedMilliseconds, Status: "Failed"));
                return new CreditChargeResultDto(false, 0, remaining, false, $"Insufficient credits: need {cost}, balance {remaining}.");
            }

            Interlocked.Add(ref _chargedTotal, cost);
            sw.Stop();
            tracer.RecordStep(new FunctionStepRecord(
                traceId, "Wbtoon.Infrastructure", nameof(CreditLedgerService), nameof(ChargeTranslationAsync),
                new { userId, safePages, isBatchDiscount }, null, new { charged = cost, remaining }, (int)sw.ElapsedMilliseconds));
            return new CreditChargeResultDto(true, cost, remaining, false, isBatchDiscount ? "Charged at 50% Batch discount." : "Charged standard credits.");
        }
        finally
        {
            userLock.Release();
        }
    }

    public async Task<UserQuotaDto> GrantCreditsAsync(Guid userId, int amount, CancellationToken ct = default)
    {
        var userLock = _userLocks.GetOrAdd(userId, _ => new SemaphoreSlim(1, 1));
        await userLock.WaitAsync(ct);
        try
        {
            var bal = await store.AddCreditsAsync(userId, amount, ct);
            return new UserQuotaDto(
                userId,
                bal,
                Interlocked.Read(ref _cacheSavedTotal),
                Interlocked.Read(ref _chargedTotal),
                bal > 0);
        }
        finally
        {
            userLock.Release();
        }
    }
}

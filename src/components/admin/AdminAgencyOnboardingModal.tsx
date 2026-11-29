'use client';

import React from 'react';
import { X, CheckCircle2, Clock, FileText, ShieldCheck, Building2, UserCheck, ExternalLink } from 'lucide-react';
import type { AgencyOnboardingData } from '@/lib/agencyOnboarding';

interface Props {
  agencyName: string;
  onboardingCompleted: boolean;
  onboardingStep: number;
  onboardingCompletedAt?: string | null;
  data: Partial<AgencyOnboardingData> | null;
  onClose: () => void;
}

function DocPreview({ label, url }: { label: string; url?: string }) {
  if (!url) {
    return (
      <div style={{
        padding: '0.65rem 0.85rem', borderRadius: '10px',
        background: 'rgba(255,255,255,0.02)', border: '1px dashed rgba(255,255,255,0.1)',
        color: '#64748b', fontSize: '0.76rem',
      }}>
        {label} : <span style={{ color: '#94a3b8' }}>Non fourni</span>
      </div>
    );
  }

  const isPdf = url.startsWith('data:application/pdf') || url.toLowerCase().includes('.pdf');
  return (
    <div style={{
      padding: '0.75rem', borderRadius: '10px',
      background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(16,185,129,0.3)',
      display: 'flex', flexDirection: 'column', gap: '0.5rem',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
        <span style={{ fontSize: '0.78rem', fontWeight: '700', color: '#e2e8f0' }}>{label}</span>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          download={!url.startsWith('http') ? `${label.replace(/\s+/g, '_')}` : undefined}
          style={{
            fontSize: '0.72rem', color: '#38bdf8', textDecoration: 'none',
            display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontWeight: '700',
          }}
        >
          Ouvrir <ExternalLink size={12} />
        </a>
      </div>
      {!isPdf && (
        <img
          src={url}
          alt={label}
          style={{ maxHeight: '120px', objectFit: 'contain', borderRadius: '6px', background: '#020202' }}
        />
      )}
    </div>
  );
}

export default function AdminAgencyOnboardingModal({
  agencyName,
  onboardingCompleted,
  onboardingStep,
  onboardingCompletedAt,
  data,
  onClose,
}: Props) {
  const infoRow = (label: string, value?: string | number | boolean | null) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.35rem 0', borderBottom: '1px solid rgba(255,255,255,0.05)', fontSize: '0.82rem' }}>
      <span style={{ color: '#94a3b8' }}>{label}</span>
      <span style={{ color: '#f8fafc', fontWeight: '600', textAlign: 'right' }}>
        {value === true ? 'Oui' : value === false ? 'Non' : value || '—'}
      </span>
    </div>
  );

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(0,0,0,0.82)',
      backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem',
    }}>
      <div style={{
        width: '100%', maxWidth: '820px', maxHeight: '90vh', overflowY: 'auto',
        background: '#0b0f19', border: '1px solid rgba(255,255,255,0.12)',
        borderRadius: '18px', padding: '1.5rem', color: '#f8fafc',
        display: 'flex', flexDirection: 'column', gap: '1.25rem',
      }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: '800' }}>
                Dossier KYB — {data?.commercialName || agencyName}
              </h3>
              {onboardingCompleted ? (
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
                  padding: '0.2rem 0.65rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: '800',
                  background: 'rgba(16,185,129,0.15)', color: '#10b981', border: '1px solid rgba(16,185,129,0.35)',
                }}>
                  <CheckCircle2 size={13} /> Dossier complet & Opérationnel
                </span>
              ) : (
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
                  padding: '0.2rem 0.65rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: '800',
                  background: 'rgba(245,158,11,0.15)', color: '#f59e0b', border: '1px solid rgba(245,158,11,0.35)',
                }}>
                  <Clock size={13} /> En cours (Étape {onboardingStep}/4)
                </span>
              )}
            </div>
            {onboardingCompletedAt && (
              <p style={{ margin: '0.3rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>
                Finalisé le {new Date(onboardingCompletedAt).toLocaleString('fr-FR')}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            style={{
              width: '34px', height: '34px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.12)',
              background: 'rgba(255,255,255,0.04)', color: '#cbd5e1', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {!data ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: '#94a3b8', background: 'rgba(255,255,255,0.02)', borderRadius: '12px' }}>
            Cette agence ne s&apos;est pas encore connectée pour remplir son dossier d&apos;activation.
          </div>
        ) : (
          <>
            {/* 1. Identité juridique */}
            <div style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: '12px', padding: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#fbbf24', fontWeight: '800', fontSize: '0.88rem', marginBottom: '0.6rem' }}>
                <Building2 size={16} /> 1. Identité juridique & entreprise
              </div>
              {infoRow('Nom commercial', data.commercialName)}
              {infoRow('Raison sociale', data.legalName)}
              {infoRow('Forme juridique', data.legalForm)}
              {infoRow('Numéro RCCM', data.rccmNumber)}
              {infoRow('Numéro ID Nat.', data.idNatNumber)}
              {infoRow('Numéro NIF', data.nifNumber)}
              {infoRow('Date de création', data.creationDate)}
              {infoRow("Années d'activité", data.yearsOfActivity)}
            </div>

            {/* 2. Représentant légal */}
            <div style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: '12px', padding: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#fbbf24', fontWeight: '800', fontSize: '0.88rem', marginBottom: '0.6rem' }}>
                <UserCheck size={16} /> 2. Représentant légal & Contacts
              </div>
              {infoRow('Nom complet', data.legalRepName)}
              {infoRow('Fonction', data.legalRepRole)}
              {infoRow('Téléphone', data.legalRepPhone)}
              {infoRow('E-mail', data.legalRepEmail)}
              {infoRow("Type de pièce d'identité", data.idCardType)}
              {infoRow('Contact opérationnel différent', data.hasDifferentOpsContact)}
              {data.hasDifferentOpsContact && (
                <>
                  {infoRow('Contact ops — Nom', data.opsContactName)}
                  {infoRow('Contact ops — Fonction', data.opsContactRole)}
                  {infoRow('Contact ops — Téléphone', data.opsContactPhone)}
                  {infoRow('Contact ops — E-mail', data.opsContactEmail)}
                </>
              )}
            </div>

            {/* 3. Assurance & Engagement */}
            <div style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: '12px', padding: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#fbbf24', fontWeight: '800', fontSize: '0.88rem', marginBottom: '0.6rem' }}>
                <ShieldCheck size={16} /> 3. Responsabilité & Assurance
              </div>
              {infoRow('Assurance sur les colis', data.hasInsurance)}
              {data.hasInsurance && infoRow('Détails assurance', data.insuranceDetails)}
              {infoRow(
                'Plafond de remboursement',
                data.refundCeilingAmount ? `${data.refundCeilingAmount} ${data.refundCeilingCurrency || 'USD'}` : '—'
              )}
              {infoRow('Engagement procédure QR & OTP', data.qrOtpCommitment)}
            </div>

            {/* 4. Pièces & Documents */}
            <div style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: '12px', padding: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#fbbf24', fontWeight: '800', fontSize: '0.88rem', marginBottom: '0.75rem' }}>
                <FileText size={16} /> 4. Pièces d&apos;identité & Documents justificatifs
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
                <DocPreview label="Logo de l'agence" url={data.logoUrl} />
                <DocPreview label="Pièce d'identité (Recto)" url={data.idCardFrontUrl} />
                <DocPreview label="Pièce d'identité (Verso)" url={data.idCardBackUrl} />
                <DocPreview label="Selfie avec pièce" url={data.selfieWithIdUrl} />
                <DocPreview label="Copie du RCCM" url={data.rccmDocUrl} />
                <DocPreview label="Copie de l'ID Nat." url={data.idNatDocUrl} />
                <DocPreview label="Attestation fiscale (NIF)" url={data.nifDocUrl} />
                <DocPreview label="Autorisation d'exercer" url={data.operatingLicenseUrl} />
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  Building2,
  UserCheck,
  FileText,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Upload,
  Camera,
  Save,
  LogOut,
  Check,
  Sparkles,
  Image as ImageIcon,
} from 'lucide-react';
import {
  AgencyOnboardingData,
  EMPTY_ONBOARDING_DATA,
  LEGAL_FORMS,
  ID_CARD_TYPES,
} from '@/lib/agencyOnboarding';

const STEPS = [
  { id: 1, title: 'Identité & Entreprise', icon: Building2 },
  { id: 2, title: 'Représentant & Identité', icon: UserCheck },
  { id: 3, title: 'Documents Justificatifs', icon: FileText },
  { id: 4, title: 'Assurance & Engagement', icon: ShieldCheck },
];

export default function AgenceOnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState<number>(1);
  const [formData, setFormData] = useState<AgencyOnboardingData>(EMPTY_ONBOARDING_DATA);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [migrationMissing, setMigrationMissing] = useState(false);
  const [completed, setCompleted] = useState(false);

  // Chargement initial du dossier sauvegardé
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/agence/onboarding');
        if (res.status === 401) {
          router.replace('/agence/login');
          return;
        }
        const json = await res.json();
        if (!active) return;
        if (json.migrationMissing) {
          setMigrationMissing(true);
        }
        if (json.onboardingCompleted) {
          router.replace('/agence/dashboard');
          return;
        }
        if (json.data) {
          setFormData({ ...EMPTY_ONBOARDING_DATA, ...json.data });
        }
        if (json.onboardingStep) {
          setStep(Math.min(4, Math.max(1, Number(json.onboardingStep))));
        }
      } catch {
        setError('Impossible de charger votre dossier. Veuillez réessayer.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [router]);

  const persistStep = useCallback(
    async (nextStep: number, dataToSave: AgencyOnboardingData) => {
      setSaving(true);
      try {
        const res = await fetch('/api/agence/onboarding', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'save_step',
            step: nextStep,
            data: dataToSave,
          }),
        });
        if (res.ok) {
          setLastSaved(
            new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
          );
        }
      } catch {
        // Silencieux pour ne pas bloquer la navigation
      } finally {
        setSaving(false);
      }
    },
    []
  );

  const updateField = <K extends keyof AgencyOnboardingData>(
    key: K,
    value: AgencyOnboardingData[K]
  ) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
    if (error) setError('');
  };

  const handleFileUpload = async (
    field: keyof AgencyOnboardingData,
    file: File | undefined
  ) => {
    if (!file) return;
    setError('');
    setUploadingField(String(field));
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('field', String(field));

      const res = await fetch('/api/agence/onboarding/upload', {
        method: 'POST',
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Échec du téléversement du fichier.');
        return;
      }

      const updated = { ...formData, [field]: json.url };
      setFormData(updated);
      await persistStep(step, updated);
    } catch {
      setError('Erreur réseau lors du téléversement.');
    } finally {
      setUploadingField(null);
    }
  };

  const validateCurrentStep = (currentStep: number): string | null => {
    if (currentStep === 1) {
      if (!formData.commercialName.trim()) return 'Le nom commercial est obligatoire.';
      if (!formData.legalName.trim()) return 'La raison sociale est obligatoire.';
      if (!formData.legalForm.trim()) return 'La forme juridique est obligatoire.';
      if (!formData.rccmNumber.trim()) return 'Le numéro RCCM est obligatoire.';
      if (!formData.idNatNumber.trim()) return 'Le numéro ID Nat. est obligatoire.';
      if (!formData.nifNumber.trim()) return 'Le numéro NIF est obligatoire.';
      if (!formData.creationDate.trim()) return 'La date de création est obligatoire.';
      if (!formData.yearsOfActivity.trim()) return 'Le nombre d’années d’activité est obligatoire.';
      if (!formData.logoUrl) return 'Le logo de l’agence est obligatoire.';
    } else if (currentStep === 2) {
      if (!formData.legalRepName.trim()) return 'Le nom complet du représentant légal est obligatoire.';
      if (!formData.legalRepRole.trim()) return 'La fonction du représentant légal est obligatoire.';
      if (!formData.legalRepPhone.trim()) return 'Le téléphone du représentant légal est obligatoire.';
      if (!formData.legalRepEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.legalRepEmail)) {
        return 'L’adresse e-mail du représentant légal est invalide.';
      }
      if (!formData.idCardFrontUrl) return 'La photo recto de la pièce d’identité est obligatoire.';
      if (!formData.idCardBackUrl) return 'La photo verso de la pièce d’identité est obligatoire.';
      if (!formData.selfieWithIdUrl) return 'Le selfie avec la pièce d’identité est obligatoire.';
      if (formData.hasDifferentOpsContact) {
        if (!formData.opsContactName.trim()) return 'Le nom du contact opérationnel est obligatoire.';
        if (!formData.opsContactPhone.trim()) return 'Le téléphone du contact opérationnel est obligatoire.';
        if (!formData.opsContactEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.opsContactEmail)) {
          return 'L’e-mail du contact opérationnel est invalide.';
        }
      }
    } else if (currentStep === 3) {
      if (!formData.rccmDocUrl) return 'La copie du RCCM est obligatoire.';
      if (!formData.idNatDocUrl) return 'La copie de l’ID Nat. est obligatoire.';
      if (!formData.nifDocUrl) return 'La copie de l’attestation fiscale (NIF) est obligatoire.';
    } else if (currentStep === 4) {
      const ceiling = Number(formData.refundCeilingAmount);
      if (!formData.refundCeilingAmount || Number.isNaN(ceiling) || ceiling <= 0) {
        return 'Indiquez un plafond de remboursement positif.';
      }
      if (!formData.qrOtpCommitment) {
        return 'Vous devez accepter l’engagement de respecter la procédure QR et OTP.';
      }
    }
    return null;
  };

  const handleNext = async () => {
    const err = validateCurrentStep(step);
    if (err) {
      setError(err);
      return;
    }
    setError('');
    const next = Math.min(4, step + 1);
    setStep(next);
    await persistStep(next, formData);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBack = async () => {
    setError('');
    const prev = Math.max(1, step - 1);
    setStep(prev);
    await persistStep(prev, formData);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleJumpStep = async (targetStep: number) => {
    if (targetStep === step) return;
    // Autoriser de revenir en arrière librement pour modifier un champ, ou d'avancer si l'étape courante est valide
    if (targetStep > step) {
      const err = validateCurrentStep(step);
      if (err) {
        setError(err);
        return;
      }
    }
    setError('');
    setStep(targetStep);
    await persistStep(targetStep, formData);
  };

  const handleComplete = async () => {
    const err = validateCurrentStep(4);
    if (err) {
      setError(err);
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/agence/onboarding', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'complete',
          step: 4,
          data: formData,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Veuillez vérifier toutes les étapes avant de soumettre.');
        return;
      }
      setCompleted(true);
    } catch {
      setError('Impossible de joindre le serveur.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await persistStep(step, formData);
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    router.replace('/agence/login');
  };

  // Styles partagés
  const inputStyle: React.CSSProperties = {
    width: '100%',
    height: '44px',
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid rgba(255,255,255,0.12)',
    borderRadius: '10px',
    padding: '0 0.9rem',
    color: '#f8fafc',
    fontSize: '0.88rem',
    outline: 'none',
    boxSizing: 'border-box',
  };

  const labelStyle: React.CSSProperties = {
    display: 'block',
    fontSize: '0.78rem',
    fontWeight: '700',
    color: '#cbd5e1',
    marginBottom: '0.4rem',
  };

  const renderUploadBox = (
    field: keyof AgencyOnboardingData,
    label: string,
    hint: string,
    required = true,
    isCamera = false
  ) => {
    const value = String(formData[field] || '');
    const isUploading = uploadingField === String(field);
    const isPdf = value.startsWith('data:application/pdf') || value.toLowerCase().includes('.pdf');

    return (
      <div
        style={{
          background: 'rgba(255,255,255,0.025)',
          border: value
            ? '1px solid rgba(16,185,129,0.4)'
            : '1px dashed rgba(255,255,255,0.18)',
          borderRadius: '12px',
          padding: '1rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.65rem',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
          <span style={{ fontSize: '0.82rem', fontWeight: '700', color: '#f8fafc' }}>
            {label} {required ? <span style={{ color: '#f59e0b' }}>*</span> : <span style={{ color: '#64748b', fontWeight: 500 }}>(Optionnel)</span>}
          </span>
          {value && (
            <span style={{ fontSize: '0.72rem', fontWeight: '700', color: '#10b981', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
              <Check size={14} /> Enregistré
            </span>
          )}
        </div>
        <p style={{ margin: 0, fontSize: '0.74rem', color: '#94a3b8' }}>{hint}</p>

        {value && !isPdf && (
          <div style={{ borderRadius: '8px', overflow: 'hidden', maxHeight: '140px', background: '#020202', display: 'flex', justifyContent: 'center' }}>
            <img src={value} alt={label} style={{ maxHeight: '140px', objectFit: 'contain' }} />
          </div>
        )}

        {value && isPdf && (
          <div style={{ padding: '0.5rem 0.75rem', borderRadius: '8px', background: 'rgba(16,185,129,0.1)', color: '#6ee7b7', fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <FileText size={16} /> Document PDF téléversé
          </div>
        )}

        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.5rem',
            padding: '0.55rem 0.9rem',
            borderRadius: '8px',
            background: value ? 'rgba(255,255,255,0.06)' : 'rgba(245,158,11,0.15)',
            border: value ? '1px solid rgba(255,255,255,0.14)' : '1px solid rgba(245,158,11,0.35)',
            color: value ? '#e2e8f0' : '#fbbf24',
            fontSize: '0.8rem',
            fontWeight: '700',
            cursor: isUploading ? 'wait' : 'pointer',
          }}
        >
          {isCamera ? <Camera size={15} /> : <Upload size={15} />}
          {isUploading ? 'Téléversement...' : value ? 'Remplacer le fichier' : 'Choisir un fichier (JPG, PNG, PDF)'}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            capture={isCamera ? 'user' : undefined}
            disabled={isUploading}
            onChange={(e) => handleFileUpload(field, e.target.files?.[0])}
            style={{ display: 'none' }}
          />
        </label>
      </div>
    );
  };

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', background: '#07090e', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8' }}>
        Chargement de votre dossier d&apos;activation...
      </div>
    );
  }

  if (completed) {
    return (
      <div style={{
        minHeight: '100vh',
        background: 'radial-gradient(ellipse at 50% 20%, rgba(16,185,129,0.12), transparent 60%), #07090e',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1.5rem', color: '#fff',
      }}>
        <div style={{
          maxWidth: '520px', width: '100%', background: 'rgba(255,255,255,0.03)',
          border: '1px solid rgba(16,185,129,0.35)', borderRadius: '20px', padding: '2.5rem 2rem', textAlign: 'center',
        }}>
          <div style={{
            width: '68px', height: '68px', borderRadius: '50%',
            background: 'rgba(16,185,129,0.15)', border: '2px solid #10b981',
            display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.25rem',
          }}>
            <Sparkles size={34} color="#10b981" />
          </div>
          <h1 style={{ fontSize: '1.45rem', fontWeight: '800', margin: '0 0 0.75rem' }}>
            Votre agence est maintenant opérationnelle !
          </h1>
          <p style={{ fontSize: '0.9rem', color: '#cbd5e1', lineHeight: 1.6, margin: '0 0 1.75rem' }}>
            Votre dossier complet a été enregistré. Votre agence <strong>{formData.commercialName}</strong> est désormais visible par les vendeurs et prête à recevoir des colis sur Moncolis.
          </p>
          <button
            onClick={() => router.replace('/agence/dashboard')}
            style={{
              width: '100%', height: '48px', borderRadius: '12px', border: 'none',
              background: 'linear-gradient(135deg, #10b981, #059669)', color: '#fff',
              fontWeight: '800', fontSize: '0.95rem', cursor: 'pointer',
            }}
          >
            Accéder à mon tableau de bord →
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{
      minHeight: '100vh',
      background: 'radial-gradient(ellipse at 25% 15%, rgba(245,158,11,0.08), transparent 50%), #07090e',
      padding: '2rem 1rem 4rem',
      color: '#f8fafc',
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
    }}>
      <div style={{ maxWidth: '780px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>

        {/* Top bar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div>
            <span style={{
              display: 'inline-block', padding: '0.25rem 0.65rem', borderRadius: '999px',
              background: 'rgba(245,158,11,0.15)', border: '1px solid rgba(245,158,11,0.35)',
              color: '#fbbf24', fontSize: '0.72rem', fontWeight: '800', marginBottom: '0.45rem',
            }}>
              ACTIVATION OBLIGATOIRE — PREMIÈRE CONNEXION
            </span>
            <h1 style={{ margin: 0, fontSize: '1.45rem', fontWeight: '800' }}>
              Finalisation du dossier Agence
            </h1>
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', color: '#94a3b8' }}>
              Tant que ce dossier n&apos;est pas terminé, votre agence reste invisible auprès des vendeurs. Vos réponses sont enregistrées à chaque étape.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <span style={{ fontSize: '0.74rem', color: saving ? '#f59e0b' : '#10b981', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
              <Save size={13} />
              {saving ? 'Sauvegarde...' : lastSaved ? `Sauvegardé à ${lastSaved}` : 'Sauvegarde auto active'}
            </span>
            <button
              onClick={() => router.push('/agence/dashboard')}
              style={{
                padding: '0.45rem 0.85rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.12)',
                background: 'rgba(255,255,255,0.04)', color: '#cbd5e1', fontSize: '0.78rem',
                fontWeight: '600', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem',
              }}
            >
              <LogOut size={14} /> Quitter et reprendre plus tard
            </button>
          </div>
        </div>

        {migrationMissing && (
          <div style={{
            background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.35)',
            borderRadius: '12px', padding: '1rem', fontSize: '0.82rem', color: '#fcd34d',
          }}>
            ⚠️ Information technique : La migration SQL <code>migrations/migration_agency_onboarding.sql</code> doit être exécutée dans Supabase pour enregistrer les dossiers.
          </div>
        )}

        {/* Stepper cliquable */}
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '0.6rem',
        }}>
          {STEPS.map((s) => {
            const Icon = s.icon;
            const isCurrent = step === s.id;
            const isDone = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => handleJumpStep(s.id)}
                style={{
                  textAlign: 'left',
                  padding: '0.75rem',
                  borderRadius: '12px',
                  background: isCurrent
                    ? 'rgba(245,158,11,0.14)'
                    : isDone
                    ? 'rgba(16,185,129,0.08)'
                    : 'rgba(255,255,255,0.025)',
                  border: isCurrent
                    ? '1px solid rgba(245,158,11,0.5)'
                    : isDone
                    ? '1px solid rgba(16,185,129,0.35)'
                    : '1px solid rgba(255,255,255,0.08)',
                  color: '#fff',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.35rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{
                    fontSize: '0.7rem', fontWeight: '800',
                    color: isCurrent ? '#fbbf24' : isDone ? '#10b981' : '#64748b',
                  }}>
                    ÉTAPE {s.id}/4
                  </span>
                  <Icon size={15} color={isCurrent ? '#fbbf24' : isDone ? '#10b981' : '#64748b'} />
                </div>
                <span style={{ fontSize: '0.78rem', fontWeight: '700', color: isCurrent ? '#fff' : '#cbd5e1' }}>
                  {s.title}
                </span>
              </button>
            );
          })}
        </div>

        {/* Formulaire principal */}
        <div style={{
          background: 'rgba(255,255,255,0.03)',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: '20px',
          padding: '1.75rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '1.25rem',
        }}>
          {error && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: '0.6rem',
              background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.35)',
              borderRadius: '10px', padding: '0.8rem 1rem', color: '#fca5a5', fontSize: '0.84rem',
            }}>
              <AlertCircle size={17} style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
          )}

          {/* ── ÉTAPE 1 : IDENTITÉ & ENTREPRISE ── */}
          {step === 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
              <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '800', color: '#fbbf24' }}>
                1. Identité juridique & entreprise
              </h2>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
                <div>
                  <label style={labelStyle}>Nom commercial *</label>
                  <input
                    style={inputStyle}
                    placeholder="Ex: KinExpress Logistics"
                    value={formData.commercialName}
                    onChange={(e) => updateField('commercialName', e.target.value)}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Raison sociale *</label>
                  <input
                    style={inputStyle}
                    placeholder="Ex: KinExpress Logistics SARL"
                    value={formData.legalName}
                    onChange={(e) => updateField('legalName', e.target.value)}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
                <div>
                  <label style={labelStyle}>Forme juridique *</label>
                  <select
                    style={inputStyle}
                    value={formData.legalForm}
                    onChange={(e) => updateField('legalForm', e.target.value)}
                  >
                    <option value="" style={{ background: '#0f172a' }}>-- Sélectionner --</option>
                    {LEGAL_FORMS.map((f) => (
                      <option key={f} value={f} style={{ background: '#0f172a' }}>{f}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>Date de création *</label>
                  <input
                    type="date"
                    style={inputStyle}
                    value={formData.creationDate}
                    onChange={(e) => updateField('creationDate', e.target.value)}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Nombre d&apos;années d&apos;activité *</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    style={inputStyle}
                    placeholder="Ex: 3"
                    value={formData.yearsOfActivity}
                    onChange={(e) => updateField('yearsOfActivity', e.target.value)}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
                <div>
                  <label style={labelStyle}>Numéro RCCM *</label>
                  <input
                    style={inputStyle}
                    placeholder="Ex: CD/KIN/RCCM/21-B-00123"
                    value={formData.rccmNumber}
                    onChange={(e) => updateField('rccmNumber', e.target.value)}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Numéro ID Nat. *</label>
                  <input
                    style={inputStyle}
                    placeholder="Ex: 01-H5300-N12345A"
                    value={formData.idNatNumber}
                    onChange={(e) => updateField('idNatNumber', e.target.value)}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Numéro NIF (Impôt) *</label>
                  <input
                    style={inputStyle}
                    placeholder="Ex: A2101234B"
                    value={formData.nifNumber}
                    onChange={(e) => updateField('nifNumber', e.target.value)}
                  />
                </div>
              </div>

              {renderUploadBox(
                'logoUrl',
                'Logo officiel de l’agence',
                'Format PNG ou JPG carré recommandé (max 2 Mo). Il sera affiché aux vendeurs.',
                true
              )}
            </div>
          )}

          {/* ── ÉTAPE 2 : REPRÉSENTANT LÉGAL & IDENTITÉ ── */}
          {step === 2 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
              <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '800', color: '#fbbf24' }}>
                2. Représentant légal & responsable du compte
              </h2>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
                <div>
                  <label style={labelStyle}>Nom complet du représentant légal *</label>
                  <input
                    style={inputStyle}
                    placeholder="Nom et prénom complets"
                    value={formData.legalRepName}
                    onChange={(e) => updateField('legalRepName', e.target.value)}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Fonction / Titre *</label>
                  <input
                    style={inputStyle}
                    placeholder="Ex: Gérant, Directeur Général"
                    value={formData.legalRepRole}
                    onChange={(e) => updateField('legalRepRole', e.target.value)}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Téléphone *</label>
                  <input
                    style={inputStyle}
                    placeholder="+243 ..."
                    value={formData.legalRepPhone}
                    onChange={(e) => updateField('legalRepPhone', e.target.value)}
                  />
                </div>
                <div>
                  <label style={labelStyle}>E-mail *</label>
                  <input
                    type="email"
                    style={inputStyle}
                    placeholder="nom@entreprise.cd"
                    value={formData.legalRepEmail}
                    onChange={(e) => updateField('legalRepEmail', e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label style={labelStyle}>Type de pièce d&apos;identité *</label>
                <select
                  style={inputStyle}
                  value={formData.idCardType}
                  onChange={(e) => updateField('idCardType', e.target.value)}
                >
                  {ID_CARD_TYPES.map((t) => (
                    <option key={t} value={t} style={{ background: '#0f172a' }}>{t}</option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
                {renderUploadBox(
                  'idCardFrontUrl',
                  'Pièce d’identité — Recto',
                  'Photo lisible de la face avant de votre pièce.',
                  true
                )}
                {renderUploadBox(
                  'idCardBackUrl',
                  'Pièce d’identité — Verso',
                  'Photo lisible de la face arrière de votre pièce.',
                  true
                )}
              </div>

              {renderUploadBox(
                'selfieWithIdUrl',
                'Selfie tenant la pièce d’identité',
                'Prenez un selfie clair en tenant votre pièce d’identité à côté de votre visage (anti-fraude).',
                true,
                true
              )}

              {/* Contact opérationnel différent */}
              <div style={{
                background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.08)',
                borderRadius: '12px', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '1rem',
              }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', cursor: 'pointer', fontSize: '0.86rem', fontWeight: '700' }}>
                  <input
                    type="checkbox"
                    checked={formData.hasDifferentOpsContact}
                    onChange={(e) => updateField('hasDifferentOpsContact', e.target.checked)}
                    style={{ width: '17px', height: '17px', accentColor: '#f59e0b' }}
                  />
                  La personne de contact opérationnelle est différente du représentant légal
                </label>

                {formData.hasDifferentOpsContact && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.9rem' }}>
                    <div>
                      <label style={labelStyle}>Nom complet (Opérationnel) *</label>
                      <input
                        style={inputStyle}
                        value={formData.opsContactName}
                        onChange={(e) => updateField('opsContactName', e.target.value)}
                      />
                    </div>
                    <div>
                      <label style={labelStyle}>Fonction</label>
                      <input
                        style={inputStyle}
                        placeholder="Ex: Responsable Dispatch"
                        value={formData.opsContactRole}
                        onChange={(e) => updateField('opsContactRole', e.target.value)}
                      />
                    </div>
                    <div>
                      <label style={labelStyle}>Téléphone *</label>
                      <input
                        style={inputStyle}
                        placeholder="+243 ..."
                        value={formData.opsContactPhone}
                        onChange={(e) => updateField('opsContactPhone', e.target.value)}
                      />
                    </div>
                    <div>
                      <label style={labelStyle}>E-mail *</label>
                      <input
                        type="email"
                        style={inputStyle}
                        value={formData.opsContactEmail}
                        onChange={(e) => updateField('opsContactEmail', e.target.value)}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── ÉTAPE 3 : DOCUMENTS JUSTIFICATIFS ── */}
          {step === 3 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
              <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '800', color: '#fbbf24' }}>
                3. Documents justificatifs de l&apos;entreprise
              </h2>
              <p style={{ margin: 0, fontSize: '0.82rem', color: '#94a3b8' }}>
                Téléversez des scans ou photos bien lisibles de vos documents officiels (JPG, PNG ou PDF, max 2 Mo par fichier).
              </p>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
                {renderUploadBox(
                  'rccmDocUrl',
                  'Copie du RCCM',
                  'Registre du Commerce et du Crédit Mobilier.',
                  true
                )}
                {renderUploadBox(
                  'idNatDocUrl',
                  'Copie de l’ID Nat.',
                  'Document d’Identification Nationale.',
                  true
                )}
                {renderUploadBox(
                  'nifDocUrl',
                  'Attestation fiscale (NIF)',
                  'Numéro d’Impôt / Attestation de la DGI.',
                  true
                )}
                {renderUploadBox(
                  'operatingLicenseUrl',
                  'Autorisation d’exercer',
                  'Si votre entreprise dispose d’une licence sectorielle ou autorisation municipale.',
                  false
                )}
              </div>
            </div>
          )}

          {/* ── ÉTAPE 4 : RESPONSABILITÉ & ASSURANCE ── */}
          {step === 4 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
              <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '800', color: '#fbbf24' }}>
                4. Responsabilité, assurance & engagement QR/OTP
              </h2>

              {/* Assurance */}
              <div style={{
                background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.08)',
                borderRadius: '12px', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.8rem',
              }}>
                <label style={labelStyle}>Disposez-vous d&apos;une assurance sur les colis transportés ? *</label>
                <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                  {[
                    { val: true, label: 'Oui, nos colis sont assurés' },
                    { val: false, label: 'Non, garantie directe par l’agence' },
                  ].map((opt) => (
                    <button
                      key={String(opt.val)}
                      type="button"
                      onClick={() => updateField('hasInsurance', opt.val)}
                      style={{
                        padding: '0.6rem 1rem',
                        borderRadius: '10px',
                        border: formData.hasInsurance === opt.val
                          ? '1px solid #f59e0b'
                          : '1px solid rgba(255,255,255,0.12)',
                        background: formData.hasInsurance === opt.val
                          ? 'rgba(245,158,11,0.16)'
                          : 'rgba(255,255,255,0.03)',
                        color: formData.hasInsurance === opt.val ? '#fbbf24' : '#cbd5e1',
                        fontWeight: '700',
                        fontSize: '0.83rem',
                        cursor: 'pointer',
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {formData.hasInsurance && (
                  <div>
                    <label style={labelStyle}>Compagnie d&apos;assurance / Numéro de police (optionnel)</label>
                    <input
                      style={inputStyle}
                      placeholder="Ex: SONAS / Police N°..."
                      value={formData.insuranceDetails}
                      onChange={(e) => updateField('insuranceDetails', e.target.value)}
                    />
                  </div>
                )}
              </div>

              {/* Plafond remboursement */}
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '1rem' }}>
                <div>
                  <label style={labelStyle}>Plafond de remboursement en cas de perte ou casse *</label>
                  <input
                    type="number"
                    min={1}
                    style={inputStyle}
                    placeholder="Ex: 500"
                    value={formData.refundCeilingAmount}
                    onChange={(e) => updateField('refundCeilingAmount', e.target.value)}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Devise *</label>
                  <select
                    style={inputStyle}
                    value={formData.refundCeilingCurrency}
                    onChange={(e) => updateField('refundCeilingCurrency', e.target.value as 'USD' | 'FC')}
                  >
                    <option value="USD" style={{ background: '#0f172a' }}>USD ($)</option>
                    <option value="FC" style={{ background: '#0f172a' }}>Franc Congolais (FC)</option>
                  </select>
                </div>
              </div>

              {/* Engagement QR & OTP */}
              <div style={{
                background: 'rgba(16,185,129,0.07)',
                border: formData.qrOtpCommitment
                  ? '1px solid rgba(16,185,129,0.5)'
                  : '1px solid rgba(255,255,255,0.14)',
                borderRadius: '14px',
                padding: '1.1rem',
              }}>
                <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', cursor: 'pointer', fontSize: '0.86rem', lineHeight: 1.55 }}>
                  <input
                    type="checkbox"
                    checked={formData.qrOtpCommitment}
                    onChange={(e) => updateField('qrOtpCommitment', e.target.checked)}
                    style={{ width: '19px', height: '19px', marginTop: '2px', accentColor: '#10b981', flexShrink: 0 }}
                  />
                  <span>
                    <strong style={{ color: '#fff' }}>Engagement procédure QR &amp; OTP *</strong>
                    <br />
                    <span style={{ color: '#cbd5e1' }}>
                      Je m&apos;engage au nom de l&apos;agence <strong>{formData.commercialName || 'partenaire'}</strong> à respecter strictement la procédure de scan QR Code à chaque étape et la validation du code OTP client lors de la remise des colis.
                    </span>
                  </span>
                </label>
              </div>
            </div>
          )}

          {/* Navigation Bas */}
          <div style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem',
            paddingTop: '1rem', borderTop: '1px solid rgba(255,255,255,0.08)', flexWrap: 'wrap',
          }}>
            {step > 1 ? (
              <button
                type="button"
                onClick={handleBack}
                disabled={saving || submitting}
                style={{
                  padding: '0.75rem 1.25rem',
                  borderRadius: '10px',
                  border: '1px solid rgba(255,255,255,0.16)',
                  background: 'rgba(255,255,255,0.04)',
                  color: '#e2e8f0',
                  fontWeight: '700',
                  fontSize: '0.88rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                }}
              >
                <ArrowLeft size={16} /> Retour (modifier l&apos;étape précédente)
              </button>
            ) : (
              <div />
            )}

            {step < 4 ? (
              <button
                type="button"
                onClick={handleNext}
                disabled={saving || !!uploadingField}
                style={{
                  padding: '0.75rem 1.5rem',
                  borderRadius: '10px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #d97706, #f59e0b)',
                  color: '#fff',
                  fontWeight: '800',
                  fontSize: '0.9rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                }}
              >
                Enregistrer et continuer <ArrowRight size={16} />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleComplete}
                disabled={submitting || saving || !!uploadingField}
                style={{
                  padding: '0.8rem 1.6rem',
                  borderRadius: '10px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #10b981, #059669)',
                  color: '#fff',
                  fontWeight: '800',
                  fontSize: '0.92rem',
                  cursor: submitting ? 'wait' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                }}
              >
                <CheckCircle2 size={17} />
                {submitting ? 'Finalisation en cours...' : 'Terminer et activer mon agence'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

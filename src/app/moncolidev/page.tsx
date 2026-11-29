'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Code2,
  KeyRound,
  Copy,
  Check,
  ShieldCheck,
  Terminal,
  Package,
  Truck,
  Globe,
  Send,
  AlertCircle,
  CheckCircle2,
  Play,
  ArrowLeft,
  Sparkles,
} from 'lucide-react';

interface KeyGenerationResult {
  success: boolean;
  id?: string;
  appName?: string;
  environment?: 'test' | 'live';
  status?: string;
  keyPrefix?: string;
  apiKey?: string | null;
  webhookSecret?: string | null;
  message?: string;
  error?: string;
}

export default function MoncoliDevPage() {
  // Formulaire de création de clé API
  const [appName, setAppName] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [platformType, setPlatformType] = useState<'custom' | 'woocommerce' | 'shopify' | 'prestashop' | 'mobile_app' | 'other'>('custom');
  const [monthlyVolume, setMonthlyVolume] = useState<'< 100' | '100 - 500' | '500 - 2000' | '2000+'>('< 100');
  const [environment, setEnvironment] = useState<'test' | 'live'>('test');
  const [webhookUrl, setWebhookUrl] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [result, setResult] = useState<KeyGenerationResult | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Mini testeur API en direct
  const [testApiKey, setTestApiKey] = useState('');
  const [testCommune, setTestCommune] = useState('Gombe');
  const [testWeight, setTestWeight] = useState('2');
  const [testingApi, setTestingApi] = useState(false);
  const [testOutput, setTestOutput] = useState<string | null>(null);

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    setResult(null);

    try {
      const res = await fetch('/api/moncolidev/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appName,
          websiteUrl: websiteUrl || undefined,
          contactName,
          contactEmail,
          contactPhone,
          platformType,
          monthlyVolume,
          environment,
          webhookUrl: webhookUrl || undefined,
        }),
      });

      const data = (await res.json()) as KeyGenerationResult;
      if (!res.ok || !data.success) {
        setFormError(data.error || 'Impossible de générer la clé API.');
      } else {
        setResult(data);
        if (data.apiKey) {
          setTestApiKey(data.apiKey);
        }
      }
    } catch {
      setFormError('Erreur réseau. Vérifiez votre connexion et réessayez.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRunTest = async (endpoint: 'agencies' | 'quotes') => {
    if (!testApiKey.trim()) {
      setTestOutput(JSON.stringify({ error: 'Collez votre clé API (mk_test_...) ci-dessus.' }, null, 2));
      return;
    }
    setTestingApi(true);
    setTestOutput(null);
    try {
      const res =
        endpoint === 'agencies'
          ? await fetch(`/api/v1/agencies?commune=${encodeURIComponent(testCommune)}&weight=${encodeURIComponent(testWeight)}`, {
              headers: { 'x-api-key': testApiKey.trim() },
            })
          : await fetch('/api/v1/quotes', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-api-key': testApiKey.trim(),
              },
              body: JSON.stringify({
                commune: testCommune,
                weight: parseFloat(testWeight) || 1,
              }),
            });

      const json = await res.json();
      setTestOutput(JSON.stringify(json, null, 2));
    } catch {
      setTestOutput(JSON.stringify({ error: 'Erreur lors de la requête de test.' }, null, 2));
    } finally {
      setTestingApi(false);
    }
  };

  const curlShipmentExample = `curl -X POST https://votre-domaine.com/api/v1/shipments \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: ${testApiKey || 'mk_test_VOTRE_CLE_API'}" \\
  -H "Idempotency-Key: ORDER-2026-001" \\
  -d '{
    "clientName": "Jean Kabongo",
    "clientPhone": "+243810000000",
    "clientAddress": "12 Av. Lukusa, Immeuble B",
    "clientCommune": "Gombe",
    "weight": 2.5,
    "packagePrice": 45,
    "externalOrderId": "ORDER-2026-001",
    "isPrepaid": false
  }'`;

  const jsQuoteExample = `const response = await fetch("https://votre-domaine.com/api/v1/quotes", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-api-key": "${testApiKey || 'mk_test_VOTRE_CLE_API'}"
  },
  body: JSON.stringify({
    commune: "Gombe",
    weight: 2
  })
});
const data = await response.json();
// data.quotes -> tarifs en USD & FC pour votre checkout`;

  return (
    <div style={{ minHeight: '100vh', background: '#050505', color: '#f8fafc', fontFamily: "'Inter', system-ui, sans-serif" }}>
      {/* Header */}
      <header style={{
        borderBottom: '1px solid rgba(255,255,255,0.08)',
        background: 'rgba(10,10,10,0.85)',
        backdropFilter: 'blur(14px)',
        position: 'sticky',
        top: 0,
        zIndex: 40,
      }}>
        <div style={{ maxWidth: '1180px', margin: '0 auto', padding: '1rem 1.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
            <div style={{
              width: '38px', height: '38px', borderRadius: '10px',
              background: 'linear-gradient(135deg, #f97316, #c2410c)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: '0 4px 16px rgba(249,115,22,0.35)',
            }}>
              <Code2 size={20} color="#fff" />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span style={{ fontWeight: '900', fontSize: '1.05rem', letterSpacing: '-0.02em' }}>Moncolis Developers</span>
                <span style={{
                  fontSize: '0.68rem', fontWeight: '800', padding: '0.15rem 0.5rem', borderRadius: '999px',
                  background: 'rgba(249,115,22,0.15)', color: '#fb923c', border: '1px solid rgba(249,115,22,0.3)',
                }}>API v1.0</span>
              </div>
              <p style={{ margin: 0, fontSize: '0.75rem', color: '#94a3b8' }}>Intégrez la livraison Moncolis dans votre e-commerce ou app</p>
            </div>
          </div>

          <nav style={{ display: 'flex', alignItems: 'center', gap: '1rem', fontSize: '0.84rem' }}>
            <a href="#api-form" style={{ color: '#cbd5e1', textDecoration: 'none', fontWeight: '600' }}>Obtenir une clé</a>
            <a href="#sandbox-tester" style={{ color: '#cbd5e1', textDecoration: 'none', fontWeight: '600' }}>Testeur</a>
            <a href="#docs" style={{ color: '#cbd5e1', textDecoration: 'none', fontWeight: '600' }}>Documentation</a>
            <Link href="/" style={{
              display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
              padding: '0.45rem 0.85rem', borderRadius: '8px',
              background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)',
              color: '#f8fafc', textDecoration: 'none', fontWeight: '600',
            }}>
              <ArrowLeft size={14} /> Accueil
            </Link>
          </nav>
        </div>
      </header>

      <main style={{ maxWidth: '1180px', margin: '0 auto', padding: '2.5rem 1.5rem 5rem' }}>
        {/* Hero */}
        <section style={{ marginBottom: '3rem' }}>
          <div style={{
            display: 'inline-flex', alignItems: 'center', gap: '0.45rem',
            padding: '0.3rem 0.8rem', borderRadius: '999px',
            background: 'rgba(249,115,22,0.1)', border: '1px solid rgba(249,115,22,0.25)',
            color: '#fb923c', fontSize: '0.76rem', fontWeight: '700', marginBottom: '1rem',
          }}>
            <Sparkles size={13} /> Portail Développeurs &amp; Partenaires E-commerce
          </div>
          <h1 style={{ fontSize: 'clamp(1.85rem, 4vw, 2.75rem)', fontWeight: '900', margin: '0 0 0.85rem', letterSpacing: '-0.03em', lineHeight: 1.15 }}>
            Connectez votre boutique en ligne au réseau <span style={{ color: '#f97316' }}>Moncolis</span>
          </h1>
          <p style={{ color: '#94a3b8', fontSize: '1rem', maxWidth: '720px', lineHeight: 1.6, margin: 0 }}>
            Calculez les frais de livraison en temps réel dans votre panier, expédiez automatiquement vos commandes dès le paiement validé et suivez chaque colis via notre API REST sécurisée.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginTop: '1.75rem' }}>
            {[
              { icon: Truck, title: 'Devis temps réel', desc: 'Tarifs USD & FC calculés selon la commune et le poids.' },
              { icon: Package, title: 'Expédition automatique', desc: 'Création de colis & génération du code de suivi MC-... en 1 appel.' },
              { icon: ShieldCheck, title: 'Sandbox immédiate', desc: 'Testez gratuitement votre intégration sans impacter les livreurs.' },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} style={{
                  background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)',
                  borderRadius: '14px', padding: '1.15rem',
                }}>
                  <Icon size={20} color="#f97316" style={{ marginBottom: '0.55rem' }} />
                  <h3 style={{ margin: '0 0 0.3rem', fontSize: '0.95rem', fontWeight: '800' }}>{item.title}</h3>
                  <p style={{ margin: 0, fontSize: '0.82rem', color: '#94a3b8', lineHeight: 1.45 }}>{item.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Formulaire + Résultat */}
        <section id="api-form" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1.75rem', alignItems: 'start', marginBottom: '3.5rem' }}>
          <div style={{
            background: '#0d1117', border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: '18px', padding: '1.75rem',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.35rem' }}>
              <KeyRound size={20} color="#f97316" />
              <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '800' }}>Demander une Clé API</h2>
            </div>
            <p style={{ margin: '0 0 1.4rem', fontSize: '0.83rem', color: '#94a3b8' }}>
              Remplissez ces informations pour obtenir votre clé Sandbox immédiate ou soumettre une demande Production.
            </p>

            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <label style={labelStyle}>Nom de la boutique ou application *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: KinMarket E-commerce"
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  style={inputStyle}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
                <div>
                  <label style={labelStyle}>Plateforme *</label>
                  <select
                    value={platformType}
                    onChange={(e) => setPlatformType(e.target.value as typeof platformType)}
                    style={inputStyle}
                  >
                    <option value="custom" style={optionStyle}>Site sur mesure (API)</option>
                    <option value="woocommerce" style={optionStyle}>WooCommerce / WordPress</option>
                    <option value="shopify" style={optionStyle}>Shopify</option>
                    <option value="prestashop" style={optionStyle}>PrestaShop</option>
                    <option value="mobile_app" style={optionStyle}>Application Mobile</option>
                    <option value="other" style={optionStyle}>Autre</option>
                  </select>
                </div>

                <div>
                  <label style={labelStyle}>Volume mensuel estimé</label>
                  <select
                    value={monthlyVolume}
                    onChange={(e) => setMonthlyVolume(e.target.value as typeof monthlyVolume)}
                    style={inputStyle}
                  >
                    <option value="< 100" style={optionStyle}>&lt; 100 colis / mois</option>
                    <option value="100 - 500" style={optionStyle}>100 à 500 colis / mois</option>
                    <option value="500 - 2000" style={optionStyle}>500 à 2000 colis / mois</option>
                    <option value="2000+" style={optionStyle}>2000+ colis / mois</option>
                  </select>
                </div>
              </div>

              <div>
                <label style={labelStyle}>URL du site web / boutique</label>
                <input
                  type="url"
                  placeholder="https://maboutique.cd"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  style={inputStyle}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
                <div>
                  <label style={labelStyle}>Nom du développeur / gérant *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Patrick Mukendi"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Téléphone / WhatsApp *</label>
                  <input
                    type="tel"
                    required
                    placeholder="+243 81 000 0000"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    style={inputStyle}
                  />
                </div>
              </div>

              <div>
                <label style={labelStyle}>Email technique (ou email compte Vendeur) *</label>
                <input
                  type="email"
                  required
                  placeholder="dev@maboutique.cd"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  style={inputStyle}
                />
              </div>

              <div>
                <label style={labelStyle}>URL Webhook HTTPS (optionnel)</label>
                <input
                  type="url"
                  placeholder="https://maboutique.cd/api/webhooks/moncolis"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  style={inputStyle}
                />
              </div>

              <div>
                <label style={labelStyle}>Environnement souhaité *</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                  <button
                    type="button"
                    onClick={() => setEnvironment('test')}
                    style={{
                      padding: '0.75rem', borderRadius: '10px', textAlign: 'left', cursor: 'pointer',
                      border: environment === 'test' ? '1px solid #f97316' : '1px solid rgba(255,255,255,0.1)',
                      background: environment === 'test' ? 'rgba(249,115,22,0.12)' : 'rgba(255,255,255,0.02)',
                      color: '#f8fafc',
                    }}
                  >
                    <div style={{ fontWeight: '800', fontSize: '0.85rem', color: environment === 'test' ? '#fb923c' : '#fff' }}>Sandbox (Test)</div>
                    <div style={{ fontSize: '0.73rem', color: '#94a3b8', marginTop: '2px' }}>Clé immédiate (mk_test_...)</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEnvironment('live')}
                    style={{
                      padding: '0.75rem', borderRadius: '10px', textAlign: 'left', cursor: 'pointer',
                      border: environment === 'live' ? '1px solid #10b981' : '1px solid rgba(255,255,255,0.1)',
                      background: environment === 'live' ? 'rgba(16,185,129,0.12)' : 'rgba(255,255,255,0.02)',
                      color: '#f8fafc',
                    }}
                  >
                    <div style={{ fontWeight: '800', fontSize: '0.85rem', color: environment === 'live' ? '#34d399' : '#fff' }}>Production (Live)</div>
                    <div style={{ fontSize: '0.73rem', color: '#94a3b8', marginTop: '2px' }}>Soumis à validation</div>
                  </button>
                </div>
              </div>

              {formError && (
                <div style={{
                  padding: '0.85rem', borderRadius: '10px',
                  background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.35)',
                  color: '#fca5a5', fontSize: '0.83rem', display: 'flex', alignItems: 'center', gap: '0.5rem',
                }}>
                  <AlertCircle size={16} style={{ flexShrink: 0 }} />
                  <span>{formError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                style={{
                  marginTop: '0.35rem', padding: '0.9rem 1.2rem', borderRadius: '12px', border: 'none',
                  background: submitting ? '#7c2d12' : 'linear-gradient(135deg, #f97316, #c2410c)',
                  color: '#fff', fontWeight: '800', fontSize: '0.95rem', cursor: submitting ? 'not-allowed' : 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem',
                }}
              >
                <Send size={16} />
                {submitting ? 'Génération en cours...' : environment === 'test' ? 'Générer ma Clé API Sandbox' : 'Envoyer la demande Production'}
              </button>
            </form>
          </div>

          {/* Colonne droite : Résultat clé API + Testeur rapide */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            {result && (
              <div style={{
                background: result.apiKey ? 'rgba(16,185,129,0.08)' : 'rgba(249,115,22,0.08)',
                border: `1px solid ${result.apiKey ? 'rgba(16,185,129,0.35)' : 'rgba(249,115,22,0.35)'}`,
                borderRadius: '18px', padding: '1.5rem',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', marginBottom: '0.65rem' }}>
                  <CheckCircle2 size={20} color={result.apiKey ? '#10b981' : '#f97316'} />
                  <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '800' }}>
                    {result.apiKey ? 'Clé API générée avec succès' : 'Demande Production enregistrée'}
                  </h3>
                </div>
                <p style={{ margin: '0 0 1rem', fontSize: '0.84rem', color: '#cbd5e1', lineHeight: 1.5 }}>{result.message}</p>

                {result.apiKey && (
                  <div style={{ marginBottom: '0.85rem' }}>
                    <div style={{ fontSize: '0.73rem', color: '#94a3b8', marginBottom: '0.3rem', fontWeight: '700' }}>VOTRE CLÉ API (À COPIER MAINTENANT)</div>
                    <div style={{
                      display: 'flex', alignItems: 'center', gap: '0.5rem',
                      background: '#050505', border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '10px', padding: '0.65rem 0.85rem',
                    }}>
                      <code style={{ flex: 1, fontSize: '0.82rem', color: '#34d399', wordBreak: 'break-all' }}>{result.apiKey}</code>
                      <button
                        type="button"
                        onClick={() => handleCopy(result.apiKey || '', 'apikey')}
                        style={copyBtnStyle}
                      >
                        {copiedId === 'apikey' ? <Check size={14} color="#10b981" /> : <Copy size={14} />}
                      </button>
                    </div>
                  </div>
                )}

                {result.webhookSecret && (
                  <div>
                    <div style={{ fontSize: '0.73rem', color: '#94a3b8', marginBottom: '0.3rem', fontWeight: '700' }}>WEBHOOK SECRET</div>
                    <div style={{
                      display: 'flex', alignItems: 'center', gap: '0.5rem',
                      background: '#050505', border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '10px', padding: '0.55rem 0.85rem',
                    }}>
                      <code style={{ flex: 1, fontSize: '0.78rem', color: '#fb923c', wordBreak: 'break-all' }}>{result.webhookSecret}</code>
                      <button
                        type="button"
                        onClick={() => handleCopy(result.webhookSecret || '', 'whsec')}
                        style={copyBtnStyle}
                      >
                        {copiedId === 'whsec' ? <Check size={14} color="#10b981" /> : <Copy size={14} />}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Testeur en direct */}
            <div id="sandbox-tester" style={{
              background: '#0d1117', border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: '18px', padding: '1.5rem',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', marginBottom: '0.35rem' }}>
                <Terminal size={18} color="#f97316" />
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '800' }}>Testeur API en direct</h3>
              </div>
              <p style={{ margin: '0 0 1rem', fontSize: '0.8rem', color: '#94a3b8' }}>
                Testez immédiatement votre clé <code>mk_test_...</code> sur les endpoints réels.
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <input
                  type="text"
                  placeholder="Collez votre clé API (mk_test_...)"
                  value={testApiKey}
                  onChange={(e) => setTestApiKey(e.target.value)}
                  style={inputStyle}
                />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px', gap: '0.65rem' }}>
                  <input
                    type="text"
                    placeholder="Commune (ex: Gombe)"
                    value={testCommune}
                    onChange={(e) => setTestCommune(e.target.value)}
                    style={inputStyle}
                  />
                  <input
                    type="number"
                    min="0.1"
                    step="0.5"
                    placeholder="Poids kg"
                    value={testWeight}
                    onChange={(e) => setTestWeight(e.target.value)}
                    style={inputStyle}
                  />
                </div>
                <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    disabled={testingApi}
                    onClick={() => handleRunTest('agencies')}
                    style={{
                      flex: 1, padding: '0.65rem 0.9rem', borderRadius: '9px',
                      border: '1px solid rgba(255,255,255,0.12)', background: 'rgba(255,255,255,0.05)',
                      color: '#fff', fontSize: '0.8rem', fontWeight: '700', cursor: 'pointer',
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem',
                    }}
                  >
                    <Play size={13} /> GET /v1/agencies
                  </button>
                  <button
                    type="button"
                    disabled={testingApi}
                    onClick={() => handleRunTest('quotes')}
                    style={{
                      flex: 1, padding: '0.65rem 0.9rem', borderRadius: '9px',
                      border: '1px solid rgba(249,115,22,0.35)', background: 'rgba(249,115,22,0.14)',
                      color: '#fb923c', fontSize: '0.8rem', fontWeight: '700', cursor: 'pointer',
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem',
                    }}
                  >
                    <Play size={13} /> POST /v1/quotes
                  </button>
                </div>

                {testOutput && (
                  <pre style={{
                    margin: '0.25rem 0 0', padding: '1rem', borderRadius: '10px',
                    background: '#050505', border: '1px solid rgba(255,255,255,0.1)',
                    fontSize: '0.75rem', color: '#e2e8f0', overflowX: 'auto', maxHeight: '260px',
                  }}>
                    {testOutput}
                  </pre>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Documentation API */}
        <section id="docs" style={{
          background: '#0d1117', border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: '18px', padding: '2rem',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem' }}>
            <Globe size={20} color="#f97316" />
            <h2 style={{ margin: 0, fontSize: '1.3rem', fontWeight: '800' }}>Documentation Rapide — API v1</h2>
          </div>
          <p style={{ margin: '0 0 1.5rem', fontSize: '0.86rem', color: '#94a3b8' }}>
            Toutes les requêtes vers <code>/api/v1/*</code> doivent inclure l&apos;en-tête <code>x-api-key: VOTRE_CLE</code> (ou <code>Authorization: Bearer VOTRE_CLE</code>).
          </p>

          {/* Endpoints summary */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem', marginBottom: '2rem' }}>
            {[
              { method: 'GET', path: '/api/v1/agencies', desc: 'Liste les agences actives et leurs zones.' },
              { method: 'POST', path: '/api/v1/quotes', desc: 'Calcule le tarif de livraison pour votre checkout.' },
              { method: 'POST', path: '/api/v1/shipments', desc: 'Crée un colis et génère son tracking_code.' },
              { method: 'GET', path: '/api/v1/shipments/:code', desc: 'Récupère le statut en temps réel du colis.' },
            ].map((ep) => (
              <div key={ep.path} style={{
                background: '#050505', border: '1px solid rgba(255,255,255,0.08)',
                borderRadius: '12px', padding: '1rem',
              }}>
                <span style={{
                  fontSize: '0.7rem', fontWeight: '800', padding: '0.15rem 0.45rem', borderRadius: '6px',
                  background: ep.method === 'GET' ? 'rgba(59,130,246,0.15)' : 'rgba(16,185,129,0.15)',
                  color: ep.method === 'GET' ? '#60a5fa' : '#34d399',
                }}>{ep.method}</span>
                <div style={{ fontFamily: 'monospace', fontSize: '0.82rem', fontWeight: '700', marginTop: '0.5rem', color: '#f8fafc' }}>{ep.path}</div>
                <p style={{ margin: '0.35rem 0 0', fontSize: '0.78rem', color: '#94a3b8' }}>{ep.desc}</p>
              </div>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.25rem' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                <span style={{ fontSize: '0.83rem', fontWeight: '700', color: '#cbd5e1' }}>1. Calculer les frais au Checkout (JS)</span>
                <button type="button" onClick={() => handleCopy(jsQuoteExample, 'js')} style={copyBtnStyle}>
                  {copiedId === 'js' ? <Check size={14} color="#10b981" /> : <Copy size={14} />}
                </button>
              </div>
              <pre style={codeBlockStyle}>{jsQuoteExample}</pre>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                <span style={{ fontSize: '0.83rem', fontWeight: '700', color: '#cbd5e1' }}>2. Créer une expédition (cURL)</span>
                <button type="button" onClick={() => handleCopy(curlShipmentExample, 'curl')} style={copyBtnStyle}>
                  {copiedId === 'curl' ? <Check size={14} color="#10b981" /> : <Copy size={14} />}
                </button>
              </div>
              <pre style={codeBlockStyle}>{curlShipmentExample}</pre>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '0.8rem',
  fontWeight: '700',
  color: '#cbd5e1',
  marginBottom: '0.35rem',
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '0.68rem 0.85rem',
  borderRadius: '10px',
  border: '1px solid rgba(255,255,255,0.12)',
  background: 'rgba(255,255,255,0.04)',
  color: '#f8fafc',
  fontSize: '0.86rem',
  outline: 'none',
  boxSizing: 'border-box',
};

const optionStyle: React.CSSProperties = {
  background: '#0d1117',
  color: '#f8fafc',
};

const copyBtnStyle: React.CSSProperties = {
  background: 'rgba(255,255,255,0.06)',
  border: '1px solid rgba(255,255,255,0.12)',
  borderRadius: '7px',
  padding: '0.35rem 0.5rem',
  color: '#cbd5e1',
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
};

const codeBlockStyle: React.CSSProperties = {
  margin: 0,
  padding: '1rem',
  borderRadius: '12px',
  background: '#050505',
  border: '1px solid rgba(255,255,255,0.08)',
  fontSize: '0.76rem',
  color: '#e2e8f0',
  overflowX: 'auto',
  lineHeight: 1.5,
};

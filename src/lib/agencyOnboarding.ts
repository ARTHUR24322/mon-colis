import { z } from 'zod';

export interface AgencyOnboardingData {
  // Étape 1 : Identité juridique & entreprise
  commercialName: string;
  legalName: string;
  legalForm: string;
  rccmNumber: string;
  idNatNumber: string;
  nifNumber: string;
  creationDate: string;
  yearsOfActivity: string;
  logoUrl: string;

  // Étape 2 : Représentant légal & responsable du compte
  legalRepName: string;
  legalRepRole: string;
  legalRepPhone: string;
  legalRepEmail: string;
  idCardType: string;
  idCardFrontUrl: string;
  idCardBackUrl: string;
  selfieWithIdUrl: string;
  hasDifferentOpsContact: boolean;
  opsContactName: string;
  opsContactRole: string;
  opsContactPhone: string;
  opsContactEmail: string;

  // Étape 3 : Documents justificatifs
  rccmDocUrl: string;
  idNatDocUrl: string;
  nifDocUrl: string;
  operatingLicenseUrl: string;

  // Étape 4 : Responsabilité & assurance
  hasInsurance: boolean;
  insuranceDetails: string;
  refundCeilingAmount: string;
  refundCeilingCurrency: 'USD' | 'FC';
  qrOtpCommitment: boolean;
}

export const EMPTY_ONBOARDING_DATA: AgencyOnboardingData = {
  commercialName: '',
  legalName: '',
  legalForm: '',
  rccmNumber: '',
  idNatNumber: '',
  nifNumber: '',
  creationDate: '',
  yearsOfActivity: '',
  logoUrl: '',

  legalRepName: '',
  legalRepRole: '',
  legalRepPhone: '',
  legalRepEmail: '',
  idCardType: 'Carte d’électeur',
  idCardFrontUrl: '',
  idCardBackUrl: '',
  selfieWithIdUrl: '',
  hasDifferentOpsContact: false,
  opsContactName: '',
  opsContactRole: '',
  opsContactPhone: '',
  opsContactEmail: '',

  rccmDocUrl: '',
  idNatDocUrl: '',
  nifDocUrl: '',
  operatingLicenseUrl: '',

  hasInsurance: false,
  insuranceDetails: '',
  refundCeilingAmount: '',
  refundCeilingCurrency: 'USD',
  qrOtpCommitment: false,
};

export const LEGAL_FORMS = [
  'Entreprise individuelle',
  'SARL',
  'SAS',
  'SA',
  'SNC',
  'ASBL',
  'Coopérative',
  'Autre',
];

export const ID_CARD_TYPES = [
  'Carte d’électeur',
  'Passeport',
  'Permis de conduire',
];

export const completeOnboardingSchema = z
  .object({
    // Étape 1
    commercialName: z.string().trim().min(2, 'Le nom commercial est requis.'),
    legalName: z.string().trim().min(2, 'La raison sociale est requise.'),
    legalForm: z.string().trim().min(2, 'La forme juridique est requise.'),
    rccmNumber: z.string().trim().min(3, 'Le numéro RCCM est requis.'),
    idNatNumber: z.string().trim().min(3, 'Le numéro ID Nat. est requis.'),
    nifNumber: z.string().trim().min(3, 'Le numéro NIF est requis.'),
    creationDate: z.string().trim().min(4, 'La date de création est requise.'),
    yearsOfActivity: z.string().trim().min(1, 'Le nombre d’années d’activité est requis.'),
    logoUrl: z.string().trim().min(10, 'Le logo de l’agence est requis.'),

    // Étape 2
    legalRepName: z.string().trim().min(2, 'Le nom complet du représentant légal est requis.'),
    legalRepRole: z.string().trim().min(2, 'La fonction du représentant légal est requise.'),
    legalRepPhone: z.string().trim().min(6, 'Le téléphone du représentant légal est requis.'),
    legalRepEmail: z.string().trim().email('L’e-mail du représentant légal est invalide.'),
    idCardType: z.string().trim().min(2, 'Le type de pièce d’identité est requis.'),
    idCardFrontUrl: z.string().trim().min(10, 'La photo recto de la pièce d’identité est requise.'),
    idCardBackUrl: z.string().trim().min(10, 'La photo verso de la pièce d’identité est requise.'),
    selfieWithIdUrl: z.string().trim().min(10, 'Le selfie avec la pièce d’identité est requis.'),
    hasDifferentOpsContact: z.boolean(),
    opsContactName: z.string().trim().optional().default(''),
    opsContactRole: z.string().trim().optional().default(''),
    opsContactPhone: z.string().trim().optional().default(''),
    opsContactEmail: z.string().trim().optional().default(''),

    // Étape 3
    rccmDocUrl: z.string().trim().min(10, 'La copie du RCCM est requise.'),
    idNatDocUrl: z.string().trim().min(10, 'La copie de l’ID Nat. est requise.'),
    nifDocUrl: z.string().trim().min(10, 'La copie de l’attestation fiscale (NIF) est requise.'),
    operatingLicenseUrl: z.string().trim().optional().default(''),

    // Étape 4
    hasInsurance: z.boolean(),
    insuranceDetails: z.string().trim().optional().default(''),
    refundCeilingAmount: z
      .string()
      .trim()
      .refine((v) => !Number.isNaN(Number(v)) && Number(v) > 0, {
        message: 'Le plafond de remboursement doit être un montant positif.',
      }),
    refundCeilingCurrency: z.enum(['USD', 'FC']),
    qrOtpCommitment: z.boolean().refine((v) => v === true, {
      message: 'Vous devez vous engager à respecter la procédure QR et OTP.',
    }),
  })
  .superRefine((data, ctx) => {
    if (data.hasDifferentOpsContact) {
      if (!data.opsContactName || data.opsContactName.length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['opsContactName'],
          message: 'Le nom du contact opérationnel est requis.',
        });
      }
      if (!data.opsContactPhone || data.opsContactPhone.length < 6) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['opsContactPhone'],
          message: 'Le téléphone du contact opérationnel est requis.',
        });
      }
      if (!data.opsContactEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.opsContactEmail)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['opsContactEmail'],
          message: 'L’e-mail du contact opérationnel est invalide.',
        });
      }
    }
  });

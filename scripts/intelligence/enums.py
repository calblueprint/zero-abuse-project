from enum import Enum, StrEnum


class USRegion(StrEnum):
    NORTHEAST = "Northeast"
    MIDWEST = "Midwest"
    SOUTH = "South"
    WEST = "West"
    EAST_COAST = "East Coast"
    WEST_COAST = "West Coast"


class ExploitationType(str, Enum):
    FINANCIAL_SEXTORTION = "financial sextortion"
    AI_GENERATED_CSAM = "AI-generated CSAM"
    ONLINE_GROOMING = "online grooming"
    DEEPFAKE_ABUSE = "deepfake abuse"
    OFFENDER_NETWORKS = "offender networks"
    NIHILISTIC_VIOLENT_NETWORKS = "nihilistic violent networks"
    OTHER = "other"


class Platform(str, Enum):
    ROBLOX = "Roblox"
    DISCORD = "Discord"
    TELEGRAM = "Telegram"
    SNAPCHAT = "Snapchat"
    INSTAGRAM = "Instagram"
    OTHER = "other"


class Technology(str, Enum):
    GENERATIVE_AI = "generative AI"
    DEEPFAKES_SYNTHETIC_MEDIA = "deepfakes/synthetic media"
    CRYPTOCURRENCY = "cryptocurrency"
    ENCRYPTED_MESSAGING = "encrypted messaging"
    GAMING_PLATFORMS = "gaming platforms"
    SOCIAL_MEDIA = "social media"
    EMERGING_TECHNOLOGY = "emerging technology"
    OTHER = "other"


class AffectedPopulation(str, Enum):
    CHILDREN = "children"
    ADOLESCENTS = "adolescents"
    BOYS = "boys"
    GIRLS = "girls"
    MALE_SURVIVORS = "male survivors"
    OTHER = "other"


class OffenderTactic(str, Enum):
    GROOMING = "grooming"
    RECRUITMENT = "recruitment"
    COERCION = "coercion"
    THREATS = "threats"
    FINANCIAL_DEMANDS = "financial demands"
    IMPERSONATION = "impersonation"
    IMAGE_MANIPULATION = "image manipulation"
    PAYMENT_DEMANDS = "payment demands"
    NETWORKED_OFFENDING = "networked offending"
    OTHER = "other"


class IntelligenceType(str, Enum):
    RESEARCH_FINDING = "research finding"
    CASE_PROSECUTION = "case/prosecution"
    COURT_DECISION = "court decision"
    LEGISLATION = "legislation"
    POLICY_REGULATORY_CHANGE = "policy/regulatory change"
    PLATFORM_UPDATE = "platform update"
    SAFETY_UPDATE = "safety update"
    PROFESSIONAL_GUIDANCE = "professional guidance"
    OTHER = "other"


class ZapProgramRelevance(str, Enum):
    PREVENTION_AND_EDUCATION = "Prevention & Education"
    INVESTIGATION_AND_JUSTICE = "Investigation & Justice"
    SURVIVOR_SUPPORT = "Survivor Support"


class OrganizationRole(str, Enum):
    EMPLOYER = "employer"
    INVESTIGATING_AGENCY = "investigating agency"
    COURT_PROSECUTOR = "court/prosecutor"
    GOVERNMENT = "government"
    PUBLISHER = "publisher"
    TECHNOLOGY_COMPANY = "technology company"
    OTHER = "other"


class Development(str, Enum):
    INCIDENT = "incident"
    ARREST = "arrest"
    CHARGE = "charge"
    CONVICTION = "conviction"
    SENTENCING = "sentencing"
    COURT_RULING = "court ruling"
    PUBLICATION = "publication"
    LEGISLATION_POLICY = "legislation/policy"
    OTHER = "other"


class IdentifierType(str, Enum):
    CASE_NUMBER = "case number"
    NAMED_INVESTIGATION = "named investigation"
    REPORT_IDENTIFIER = "report identifier"
    BILL_NUMBER = "bill number"

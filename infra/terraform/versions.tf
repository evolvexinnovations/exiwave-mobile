terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
    tls = {
      source  = "hashicorp/tls"
      version = "~> 4.0"
    }
  }
  # Remote state: configure per environment, e.g.
  # backend "s3" { bucket = "exiwave-tfstate" key = "backend/prod.tfstate" region = "ap-south-1" dynamodb_table = "exiwave-tflock" }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Project = "exiwave", Environment = var.environment, ManagedBy = "terraform" }
  }
}

# CloudFront only accepts ACM certificates from us-east-1 (used by web.tf for www.exiwave.org).
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"
  default_tags {
    tags = { Project = "exiwave", Environment = var.environment, ManagedBy = "terraform" }
  }
}

# Terraform configuration for wormnews.net static site
# S3 + CloudFront + ACM + Route53

terraform {
  required_version = ">= 1.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

# Default provider (us-west-1)
provider "aws" {
  region  = var.aws_region
  profile = var.aws_profile

  default_tags {
    tags = {
      Project     = "wormnews"
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}

# Provider for ACM certificates (CloudFront requires us-east-1)
provider "aws" {
  alias   = "useast1"
  region  = "us-east-1"
  profile = var.aws_profile

  default_tags {
    tags = {
      Project     = "wormnews"
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}

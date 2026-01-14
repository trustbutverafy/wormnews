variable "domain_name" {
  description = "The domain name for the site"
  type        = string
}

variable "environment" {
  description = "Environment name"
  type        = string
  default     = "production"
}

variable "aws_profile" {
  description = "AWS CLI profile to use"
  type        = string
}

variable "aws_region" {
  description = "AWS region for resources (S3, etc.)"
  type        = string
  default     = "us-west-1"
}

variable "hosted_zone_id" {
  description = "Route53 hosted zone ID"
  type        = string
}

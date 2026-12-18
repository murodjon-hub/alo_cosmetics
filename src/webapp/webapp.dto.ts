import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { MAX_FILTER_CATEGORIES } from '../modules/products/products.service';

export class ProductQueryDto {
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  /** Comma-separated category ids; products must be in all of them. */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value))
  @IsArray()
  @ArrayMaxSize(MAX_FILTER_CATEGORIES)
  @IsUUID('all', { each: true })
  categoryIds?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(64)
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000)
  page?: number;
}

export class PageQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000)
  page?: number;
}

export class AddCartItemDto {
  @IsUUID()
  variantId: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  quantity: number = 1;
}

export class SetQuantityDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000)
  quantity: number;
}

export class WebCheckoutDto {
  @IsString()
  @Length(2, 128)
  customerName: string;

  @IsString()
  @Length(5, 32)
  phone: string;

  @IsString()
  @Length(5, 500)
  address: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  /** Client-generated per checkout form; makes repeated submits return the same order. */
  @Matches(/^[A-Za-z0-9_-]{8,64}$/)
  idempotencyKey: string;

  /** Total shown to the customer; checkout is refused if prices/cart changed meanwhile. */
  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedTotal: number;
}

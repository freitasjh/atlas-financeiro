import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import {
  createCategoryRequest,
  updateCategoryRequest,
  type CategoryEnvelope,
  type CategoryListEnvelope,
  type CategoryUsageEnvelope,
  type CreateCategoryRequest,
  type UpdateCategoryRequest,
} from '@shared/v1';
import { AuthGuard } from '../auth/auth.guard';
import type { Principal } from '../auth/token-verifier';
import { CategoryFieldErrorFilter } from './categories-error.filter';
import { CategoriesService } from './categories.service';

/**
 * RF-01..RF-05 — rotas congeladas na SPEC §5.4. Dono sempre de `Principal.sub`
 * (AuthGuard); nenhum payload aceita `user_id`. 404 é fixo sem PII; 409 carrega
 * `usageCount`; 204 sem corpo.
 */
@Controller('categories')
@UseGuards(AuthGuard)
@UseFilters(CategoryFieldErrorFilter)
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  async list(@Req() request: { principal: Principal }): Promise<CategoryListEnvelope> {
    return {
      version: 'v1',
      data: await this.categories.list(request.principal.sub),
    };
  }

  @Get(':id/usage')
  async usage(
    @Param('id') id: string,
    @Req() request: { principal: Principal },
  ): Promise<CategoryUsageEnvelope> {
    return {
      version: 'v1',
      data: { usageCount: await this.categories.usage(request.principal.sub, id) },
    };
  }

  @Post()
  @HttpCode(201)
  async create(
    @Body({ schema: createCategoryRequest }) body: CreateCategoryRequest,
    @Req() request: { principal: Principal },
  ): Promise<CategoryEnvelope> {
    return {
      version: 'v1',
      data: await this.categories.create(request.principal.sub, body),
    };
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body({ schema: updateCategoryRequest }) patch: UpdateCategoryRequest,
    @Req() request: { principal: Principal },
  ): Promise<CategoryEnvelope> {
    return {
      version: 'v1',
      data: await this.categories.update(request.principal.sub, id, patch),
    };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @Param('id') id: string,
    @Req() request: { principal: Principal },
  ): Promise<void> {
    await this.categories.delete(request.principal.sub, id);
  }
}
